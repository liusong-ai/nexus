"""Nexus REST API server.

Endpoints:
  GET    /v1/health                    — backend health
  GET    /v1/projects                  — list projects
  DELETE /v1/projects/{name}           — delete a project namespace
  GET    /v1/status/{project}          — index statistics
  POST   /v1/search                    — hybrid search
  POST   /v1/context                   — formatted context for prompt injection
  POST   /v1/index                     — trigger an index build
  GET    /v1/skills                    — list skills
  POST   /v1/skills/{category}/{name}/run
                                       — run a skill
  GET    /v1/memory                    — list/search memories
  POST   /v1/memory                    — add a memory
  DELETE /v1/memory/{memory_id}        — delete a memory
  POST   /v1/nexus/chat                — RAG + memory augmented chat
  POST   /v1/nexus/agent               — agent mode SSE stream
  POST   /v1/nexus/plan                — plan mode SSE stream
  GET    /v1/models                    — proxy backend model list
  POST   /v1/chat/completions          — OpenAI-compatible completion

Run:
    python -m nexus.api.server
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from datetime import datetime
import httpx
from fastapi import Depends, FastAPI, HTTPException, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from nexus.core.config import NexusConfig
from nexus.runtime import get_runtime

log = logging.getLogger(__name__)


# ── Pydantic request/response models ─────────────────────────────────────────

class SearchRequest(BaseModel):
    query: str
    project: str | None = None
    top_k: int = Field(default=5, ge=1, le=50)
    language: str | None = None
    kind: str | None = None


class ContextRequest(BaseModel):
    query: str
    project: str | None = None
    top_k: int = Field(default=5, ge=1, le=20)
    format: str = "markdown"


class IndexRequest(BaseModel):
    root: str
    project: str | None = None
    rebuild: bool = False


# ── App factory ───────────────────────────────────────────────────────────────

def create_app(config: NexusConfig | None = None) -> FastAPI:
    cfg = config or NexusConfig.default()
    rt = get_runtime(cfg)

    app = FastAPI(
        title="Nexus API",
        version="0.5.0",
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

    def _resolve_project(project: str | None = None, root: str | None = None) -> str:
        candidate = (project or "").strip()
        if candidate:
            return candidate
        root_candidate = (root or "").strip()
        if root_candidate:
            return Path(root_candidate).expanduser().resolve().name
        return ""

    def _project_dir(project: str) -> Path:
        return cfg.storage_path(project)

    def _project_meta_path(project: str) -> Path:
        return _project_dir(project) / "project.json"

    def _load_project_meta(project: str) -> dict:
        meta_path = _project_meta_path(project)
        if not meta_path.exists():
            return {}
        try:
            return json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save_project_meta(project: str, root: Path) -> None:
        path = _project_dir(project)
        path.mkdir(parents=True, exist_ok=True)
        payload = {
            "project": project,
            "root": str(root),
            "last_indexed_at": datetime.utcnow().isoformat(timespec="seconds") + "Z",
        }
        _project_meta_path(project).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def _latest_workspace_mtime(root: Path) -> float | None:
        if not root.exists() or not root.is_dir():
            return None
        skip_dirs = set(cfg.index.skip_dirs)
        latest = 0.0
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in skip_dirs]
            for filename in filenames:
                if filename.startswith("."):
                    continue
                try:
                    ts = (Path(dirpath) / filename).stat().st_mtime
                except OSError:
                    continue
                if ts > latest:
                    latest = ts
        return latest or None

    def _project_stats(project: str) -> dict:
        from nexus.core.storage.factory import create_store
        from nexus.rag.bm25 import BM25Index
        path = _project_dir(project)
        meta = _load_project_meta(project)
        if not path.exists():
            return {
                "project": project,
                "vector_nodes": 0,
                "bm25_nodes": 0,
                "indexed_files": 0,
                "last_updated": None,
                "last_indexed_at": meta.get("last_indexed_at"),
                "workspace_root": meta.get("root", ""),
                "manifest_age_seconds": None,
                "indexed": False,
                "empty": True,
                "stale": False,
                "backend": cfg.backend.type,
                "storage": cfg.storage.type,
            }
        manifest_path = path / "manifest.json"
        indexed_files = 0
        last_updated = None
        manifest_age_seconds = None
        if manifest_path.exists():
            try:
                indexed_files = len(json.loads(manifest_path.read_text(encoding="utf-8")))
            except Exception:
                indexed_files = 0
            ts = manifest_path.stat().st_mtime
            last_updated = datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M")
            manifest_age_seconds = max(0, int(datetime.now().timestamp() - ts))
        store = create_store(cfg, project)
        bm25 = BM25Index(path)
        vector_nodes = store.count()
        workspace_root = meta.get("root", "")
        indexed = manifest_path.exists() or vector_nodes > 0 or len(bm25) > 0
        empty = indexed_files == 0 and vector_nodes == 0 and len(bm25) == 0
        stale = False
        if manifest_path.exists() and workspace_root:
            latest_workspace_mtime = _latest_workspace_mtime(Path(workspace_root).expanduser())
            stale = bool(latest_workspace_mtime and latest_workspace_mtime > manifest_path.stat().st_mtime)
        return {
            "project": project,
            "vector_nodes": vector_nodes,
            "bm25_nodes": len(bm25),
            "indexed_files": indexed_files,
            "last_updated": last_updated,
            "last_indexed_at": meta.get("last_indexed_at"),
            "workspace_root": workspace_root,
            "manifest_age_seconds": manifest_age_seconds,
            "indexed": indexed,
            "empty": empty,
            "stale": stale,
            "backend": cfg.backend.type,
            "storage": cfg.storage.type,
        }

    @app.get("/v1/health")
    async def health():
        ok = await rt.backend.health_check()
        return {"status": "ok" if ok else "degraded", "backend": cfg.backend.type}

    @app.get("/v1/projects", dependencies=[auth])
    async def list_projects():
        from nexus.core.storage.factory import create_store
        projects_dir = Path(cfg.storage.path).expanduser() / "projects"
        projects = []
        if projects_dir.exists():
            for d in projects_dir.iterdir():
                if not d.is_dir():
                    continue
                manifest_path = d / "manifest.json"
                if manifest_path.exists():
                    projects.append(d.name)
                    continue
                try:
                    if create_store(cfg, d.name).count() > 0:
                        projects.append(d.name)
                except Exception:
                    continue
        return {"projects": sorted(projects)}

    @app.delete("/v1/projects/{name}", dependencies=[auth])
    async def delete_project(name: str):
        import shutil
        path = cfg.storage_path(name)
        if not path.exists():
            raise HTTPException(status_code=404, detail=f"Project not found: {name}")
        shutil.rmtree(path, ignore_errors=True)
        # evict from runtime cache
        rt._projects.pop(name, None)
        return {"deleted": name}

    @app.get("/v1/status/{project}", dependencies=[auth])
    async def index_status(project: str):
        project_name = _resolve_project(project)
        if not project_name:
            raise HTTPException(status_code=400, detail="project is required")
        return _project_stats(project_name)

    @app.get("/v1/projects/health", dependencies=[auth])
    async def project_health(project: str = ""):
        project_name = _resolve_project(project)
        if not project_name:
            raise HTTPException(status_code=400, detail="project is required")
        return _project_stats(project_name)

    @app.post("/v1/search", dependencies=[auth])
    async def search(req: SearchRequest):
        project = _resolve_project(req.project)
        if not project:
            raise HTTPException(status_code=400, detail="project is required")
        ctx = rt.project(project)
        results = await ctx.search(req.query, top_k=req.top_k)
        if req.language:
            results = [r for r in results if r.get("language", "").lower() == req.language.lower()]
        if req.kind:
            results = [r for r in results if r.get("kind", "").lower() == req.kind.lower()]
        return {"query": req.query, "results": results[:req.top_k]}

    @app.post("/v1/context", dependencies=[auth])
    async def get_context(req: ContextRequest):
        project = _resolve_project(req.project)
        if not project:
            raise HTTPException(status_code=400, detail="project is required")
        ctx = rt.project(project)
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
        root_path = Path(req.root).expanduser().resolve()
        if not root_path.exists() or not root_path.is_dir():
            raise HTTPException(status_code=400, detail=f"Index root does not exist or is not a directory: {req.root}")
        project = _resolve_project(req.project, req.root)
        if not project:
            raise HTTPException(status_code=400, detail="project is required")
        ctx = rt.project(project)
        stats = await ctx.indexer.build(root_path, rebuild=req.rebuild)
        _save_project_meta(project, root_path)
        return {
            "project": project,
            "root": str(root_path),
            "files_scanned": stats.files_scanned,
            "files_indexed": stats.files_indexed,
            "nodes_added": stats.nodes_added,
            "errors": stats.errors[:10],
        }

    # ── Skills ────────────────────────────────────────────────────────────────

    @app.get("/v1/skills", dependencies=[auth])
    async def list_skills(category: str | None = None, tag: str | None = None):
        from nexus.skills.registry import get_registry
        reg = get_registry()
        skills = reg.list(category=category, tag=tag)
        return {
            "skills": [
                {
                    "slug": s.slug,
                    "name": s.name,
                    "category": s.category,
                    "description": s.description,
                    "persona": s.persona,
                    "tags": s.tags,
                    "expose": s.expose,
                }
                for s in skills
            ],
            "categories": reg.categories(),
        }

    @app.post("/v1/skills/{category}/{name}/run", dependencies=[auth])
    async def run_skill(
        category: str,
        name: str,
        request: Request,
    ):
        from nexus.skills.registry import get_registry
        from nexus.skills.runner import SkillRunner
        body = await request.json()
        reg = get_registry()
        skill = reg.get(category, name)
        if not skill:
            raise HTTPException(status_code=404, detail=f"Skill not found: {category}/{name}")
        runner = SkillRunner(reg, rt.backend)
        result = await runner.run(
            skill,
            arguments=body.get("arguments", ""),
            selection=body.get("selection", ""),
            temperature=body.get("temperature", 0.7),
        )
        return {"slug": skill.slug, "result": result}

    # ── Memory ────────────────────────────────────────────────────────────────

    @app.get("/v1/memory", dependencies=[auth])
    async def list_memory(project: str = "", type: str = "", q: str = "", limit: int = 50):
        from nexus.memory.manager import get_memory_manager
        mgr = get_memory_manager(cfg)
        if q:
            entries = await mgr.recall(q, project=project, type=type, limit=limit)
        else:
            entries = mgr.list(project=project, type=type, limit=limit)
        return {
            "memories": [
                {"id": e.id, "content": e.content, "type": e.type,
                 "project": e.project, "tags": e.tags, "created_at": e.created_at}
                for e in entries
            ],
            "count": len(entries),
        }

    @app.post("/v1/memory", dependencies=[auth])
    async def add_memory(request: Request):
        from nexus.memory.manager import get_memory_manager
        body = await request.json()
        if not body.get("content"):
            raise HTTPException(status_code=400, detail="content is required")
        mgr = get_memory_manager(cfg)
        entry = await mgr.add(
            body["content"],
            type=body.get("type", "fact"),
            project=body.get("project", ""),
            tags=body.get("tags") or [],
        )
        return {"id": entry.id, "content": entry.content, "type": entry.type,
                "created_at": entry.created_at}

    @app.delete("/v1/memory/{memory_id}", dependencies=[auth])
    async def delete_memory(memory_id: str):
        from nexus.memory.manager import get_memory_manager
        mgr = get_memory_manager(cfg)
        ok = mgr.delete(memory_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Memory not found")
        return {"deleted": memory_id}

    # ── Nexus native chat (RAG + memory augmented) ────────────────────────────

    @app.post("/v1/nexus/chat", dependencies=[auth])
    async def nexus_chat(request: Request):
        """Chat endpoint that auto-injects RAG context and persistent memories."""
        import json as _json
        body = await request.json()
        messages: list[dict] = body.get("messages", [])
        model = body.get("model") or cfg.backend.llm_model
        project = _resolve_project(body.get("project"))
        use_rag = body.get("use_rag", True)
        use_memory = body.get("use_memory", True)
        stream = body.get("stream", True)

        # Last user message used as query for RAG + memory retrieval
        user_query = next(
            (m["content"] for m in reversed(messages) if m.get("role") == "user"), ""
        )

        # Build system prompt with injected context
        system_parts: list[str] = []

        if use_memory and user_query and project:
            from nexus.memory.manager import get_memory_manager
            mgr = get_memory_manager(cfg)
            memories = await mgr.recall(user_query, project=project, limit=5)
            if memories:
                mem_text = "\n".join(
                    f"- [{e.type}] {e.content}" for e in memories
                )
                system_parts.append(f"## Relevant memories\n{mem_text}")

        if use_rag and user_query and project:
            try:
                ctx = rt.project(project)
                results = await ctx.search(user_query, top_k=4)
                if results:
                    snippets = []
                    for r in results:
                        loc = f"{r.get('file_path','')}:{r.get('start_line','?')}"
                        snippets.append(f"```\n# {loc}\n{r['text'][:400]}\n```")
                    system_parts.append("## Relevant code context\n" + "\n\n".join(snippets))
            except Exception as e:
                log.debug("RAG lookup failed: %s", e)

        augmented = list(messages)
        if system_parts:
            system_content = "\n\n".join(system_parts)
            # Prepend or merge into existing system message
            existing_sys = next((i for i, m in enumerate(augmented) if m["role"] == "system"), None)
            if existing_sys is not None:
                augmented[existing_sys] = {
                    "role": "system",
                    "content": system_content + "\n\n" + augmented[existing_sys]["content"],
                }
            else:
                augmented.insert(0, {"role": "system", "content": system_content})

        payload = {"model": model, "messages": augmented, "stream": stream}
        oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
        headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}

        if stream:
            async def _stream():
                async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
                    async with client.stream("POST", oai_url, json=payload, headers=headers) as resp:
                        async for chunk in resp.aiter_bytes():
                            yield chunk
            return StreamingResponse(_stream(), media_type="text/event-stream")
        else:
            async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
                resp = await client.post(oai_url, json=payload, headers=headers)
                return JSONResponse(content=resp.json(), status_code=resp.status_code)

    # ── Agent / Plan endpoints ────────────────────────────────────────────────

    @app.post("/v1/nexus/agent", dependencies=[auth])
    async def nexus_agent(request: Request):
        """Agent mode: LLM autonomously calls tools until task is complete."""
        from nexus.api.agent import agent_stream
        body = await request.json()
        messages = body.get("messages", [])
        model = body.get("model") or cfg.backend.llm_model
        workspace_root = body.get("workspace_root", "")
        project = _resolve_project(body.get("project"), workspace_root)
        if not workspace_root:
            workspace_root = _load_project_meta(project).get("root", "")
        task_id = body.get("task_id", "")
        require_approval = body.get("require_approval", False)

        async def _gen():
            async for chunk in agent_stream(
                messages, model, cfg,
                workspace_root=workspace_root, project=project,
                task_id=task_id, require_approval=require_approval,
            ):
                yield chunk

        return StreamingResponse(_gen(), media_type="text/event-stream")

    @app.post("/v1/nexus/plan", dependencies=[auth])
    async def nexus_plan(request: Request):
        """Plan mode: generate a step-by-step plan, then execute each step with tools."""
        from nexus.api.agent import plan_stream
        body = await request.json()
        messages = body.get("messages", [])
        model = body.get("model") or cfg.backend.llm_model
        workspace_root = body.get("workspace_root", "")
        project = _resolve_project(body.get("project"), workspace_root)
        if not workspace_root:
            workspace_root = _load_project_meta(project).get("root", "")
        task_id = body.get("task_id", "")

        async def _gen():
            async for chunk in plan_stream(
                messages, model, cfg,
                workspace_root=workspace_root, project=project,
                task_id=task_id,
            ):
                yield chunk

        return StreamingResponse(_gen(), media_type="text/event-stream")

    @app.post("/v1/nexus/cancel", dependencies=[auth])
    async def nexus_cancel(request: Request):
        """Cancel a running agent/plan task by task_id."""
        from nexus.api.agent import cancel_task
        body = await request.json()
        task_id = body.get("task_id", "")
        if not task_id:
            raise HTTPException(status_code=400, detail="task_id is required")
        cancelled = cancel_task(task_id)
        return {"cancelled": cancelled, "task_id": task_id}

    @app.post("/v1/nexus/approve", dependencies=[auth])
    async def nexus_approve(request: Request):
        """Resolve a pending tool approval request."""
        from nexus.api.agent import resolve_approval
        body = await request.json()
        request_id = body.get("request_id", "")
        approved = bool(body.get("approved", False))
        if not request_id:
            raise HTTPException(status_code=400, detail="request_id is required")
        resolved = resolve_approval(request_id, approved)
        return {"resolved": resolved, "approved": approved}

    # ── OpenAI-compatible proxy endpoints ────────────────────────────────────

    @app.get("/v1/models")
    async def list_models():
        """Proxy LM Studio's model list so clients see all loaded models."""
        oai_url = cfg.backend.base_url.rstrip("/") + "/models"
        headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(oai_url, headers=headers)
                return JSONResponse(content=resp.json(), status_code=resp.status_code)
        except Exception as e:
            log.warning("Failed to fetch models from backend: %s", e)
            # Fallback: return the configured default model
            return JSONResponse(content={
                "object": "list",
                "data": [{"id": cfg.backend.llm_model, "object": "model"}],
            })

    @app.post("/v1/chat/completions", dependencies=[auth])
    async def chat_completions(request: Request):
        body = await request.json()

        # Fall back to config model only if client didn't specify one
        if not body.get("model"):
            body["model"] = cfg.backend.llm_model

        oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
        headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}
        stream  = body.get("stream", False)

        if stream:
            # Client must stay alive for the full stream — create it inside the generator
            async def _passthrough():
                async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
                    async with client.stream("POST", oai_url, json=body, headers=headers) as resp:
                        async for chunk in resp.aiter_bytes():
                            yield chunk

            return StreamingResponse(_passthrough(), media_type="text/event-stream")
        else:
            async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
                oai_resp = await client.post(oai_url, json=body, headers=headers)
                return JSONResponse(content=oai_resp.json(), status_code=oai_resp.status_code)

    return app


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
