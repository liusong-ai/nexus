"""Nexus REST API server.

Endpoints:
  POST /v1/search                 — hybrid search
  POST /v1/context                — formatted context for prompt injection
  POST /v1/index                  — trigger an index build
  GET  /v1/projects               — list projects
  GET  /v1/status/{project}       — index statistics
  GET  /v1/health                 — backend health

  POST /v1/chat/completions       — OpenAI-compatible completion (streaming)

Run:
    python -m nexus.api.server
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from typing import AsyncIterator

from fastapi import Depends, FastAPI, HTTPException, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from nexus.core.config import NexusConfig
from nexus.runtime import NexusRuntime, get_runtime

log = logging.getLogger(__name__)


# ── Pydantic request/response models ─────────────────────────────────────────

class SearchRequest(BaseModel):
    query: str
    project: str = "default"
    top_k: int = Field(default=5, ge=1, le=50)
    language: str | None = None
    kind: str | None = None


class ContextRequest(BaseModel):
    query: str
    project: str = "default"
    top_k: int = Field(default=5, ge=1, le=20)
    format: str = "markdown"


class IndexRequest(BaseModel):
    root: str
    project: str = "default"
    rebuild: bool = False


# OpenAI-compatible models
class ChatMessage(BaseModel):
    role: str
    content: str


class ChatCompletionRequest(BaseModel):
    model: str = "nexus"
    messages: list[ChatMessage]
    stream: bool = False
    max_tokens: int | None = None
    temperature: float = 0.7


# ── App factory ───────────────────────────────────────────────────────────────

def create_app(config: NexusConfig | None = None) -> FastAPI:
    cfg = config or NexusConfig.default()
    rt = get_runtime(cfg)

    app = FastAPI(
        title="Nexus API",
        version="0.1.0",
        description="Local AI infrastructure — RAG, search, and context for agents",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.api.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Store config + runtime on app state
    app.state.config = cfg
    app.state.runtime = rt

    # Anthropic Messages API proxy (for nexus launch claude)
    from nexus.api.anthropic_proxy import create_anthropic_router
    app.include_router(create_anthropic_router(cfg.backend))

    # Web UI
    from nexus.ui.web import create_ui_router
    app.include_router(create_ui_router(cfg))

    # ── Auth dependency ───────────────────────────────────────────────────────

    def _check_auth(authorization: str | None = Header(default=None)) -> None:
        if not cfg.api.api_key:
            return
        expected = f"Bearer {cfg.api.api_key}"
        if authorization != expected:
            raise HTTPException(status_code=401, detail="Invalid API key")

    auth = Depends(_check_auth)

    # ── Routes ────────────────────────────────────────────────────────────────

    @app.get("/v1/health")
    async def health():
        ok = await rt.backend.health_check()
        return {"status": "ok" if ok else "degraded", "backend": cfg.backend.type}

    @app.get("/v1/projects", dependencies=[auth])
    async def list_projects():
        base = cfg.storage_path("default").parent
        projects = ["default"]
        projects_dir = base / "projects"
        if projects_dir.exists():
            projects += [d.name for d in projects_dir.iterdir() if d.is_dir()]
        return {"projects": sorted(projects)}

    @app.get("/v1/status/{project}", dependencies=[auth])
    async def index_status(project: str = "default"):
        ctx = rt.project(project)
        return {
            "project": project,
            "vector_nodes": ctx.store.count(),
            "bm25_nodes": len(ctx.bm25),
            "indexed_files": len(ctx.indexer._manifest),
            "backend": cfg.backend.type,
            "storage": cfg.storage.type,
        }

    @app.post("/v1/search", dependencies=[auth])
    async def search(req: SearchRequest):
        ctx = rt.project(req.project)
        results = await ctx.search(req.query, top_k=req.top_k)
        if req.language:
            results = [r for r in results if r.get("language", "").lower() == req.language.lower()]
        if req.kind:
            results = [r for r in results if r.get("kind", "").lower() == req.kind.lower()]
        return {"query": req.query, "results": results[:req.top_k]}

    @app.post("/v1/context", dependencies=[auth])
    async def get_context(req: ContextRequest):
        ctx = rt.project(req.project)
        results = await ctx.search(req.query, top_k=req.top_k)
        if req.format == "raw":
            text = "\n\n---\n\n".join(r["text"] for r in results)
        else:
            parts = []
            for i, r in enumerate(results, 1):
                parts.append(
                    f"### [{i}] {r.get('kind','chunk')}: "
                    f"{r.get('qualified_name') or r.get('name') or r.get('file_path','')}"
                    f"  ({r.get('file_path','')}:{r.get('start_line','?')})\n"
                    f"{r['text']}"
                )
            text = "<context>\n" + "\n\n".join(parts) + "\n</context>"
        return {"query": req.query, "context": text, "result_count": len(results)}

    @app.post("/v1/index", dependencies=[auth])
    async def trigger_index(req: IndexRequest):
        from pathlib import Path
        ctx = rt.project(req.project)
        stats = await ctx.indexer.build(Path(req.root), rebuild=req.rebuild)
        return {
            "project": req.project,
            "root": req.root,
            "files_scanned": stats.files_scanned,
            "files_indexed": stats.files_indexed,
            "nodes_added": stats.nodes_added,
            "errors": stats.errors[:10],
        }

    # ── OpenAI-compatible completion ─────────────────────────────────────────

    @app.post("/v1/chat/completions", dependencies=[auth])
    async def chat_completions(req: ChatCompletionRequest):
        user_msg = next(
            (m.content for m in reversed(req.messages) if m.role == "user"), ""
        )

        if req.stream:
            return StreamingResponse(
                _stream_completion(rt, user_msg, req),
                media_type="text/event-stream",
            )

        text = await rt.backend.complete(
            user_msg,
            temperature=req.temperature,
            **({"max_tokens": req.max_tokens} if req.max_tokens else {}),
        )
        return _completion_response(req.model, text)

    return app


# ── OpenAI response helpers ───────────────────────────────────────────────────

def _completion_response(model: str, content: str) -> dict:
    return {
        "id": f"chatcmpl-{uuid.uuid4().hex[:8]}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": -1, "completion_tokens": -1, "total_tokens": -1},
    }


async def _stream_completion(
    rt: NexusRuntime, prompt: str, req: ChatCompletionRequest
) -> AsyncIterator[str]:
    import json
    cid = f"chatcmpl-{uuid.uuid4().hex[:8]}"
    created = int(time.time())

    async for token in await rt.backend.stream_complete(
        prompt,
        temperature=req.temperature,
        **({"max_tokens": req.max_tokens} if req.max_tokens else {}),
    ):
        chunk = {
            "id": cid,
            "object": "chat.completion.chunk",
            "created": created,
            "model": req.model,
            "choices": [{"index": 0, "delta": {"content": token}, "finish_reason": None}],
        }
        yield f"data: {json.dumps(chunk)}\n\n"

    done = {
        "id": cid,
        "object": "chat.completion.chunk",
        "created": created,
        "model": req.model,
        "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
    }
    yield f"data: {json.dumps(done)}\n\n"
    yield "data: [DONE]\n\n"


# ── Entry point ───────────────────────────────────────────────────────────────

def main() -> None:
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser(description="Nexus REST API server")
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--config", default=None)
    args = parser.parse_args()

    cfg = NexusConfig.from_yaml(args.config) if args.config else NexusConfig.default()
    host = args.host or cfg.api.host
    port = args.port or cfg.api.port

    logging.basicConfig(level=getattr(logging, cfg.logging.level, logging.INFO))
    app = create_app(cfg)

    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    main()
