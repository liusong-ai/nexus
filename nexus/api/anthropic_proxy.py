"""Anthropic Messages API proxy.

Translates Anthropic /v1/messages ↔ OpenAI /v1/chat/completions so that
Claude Code (and any Anthropic-SDK client) can use a local OpenAI-compatible
LLM backend transparently.

Format differences handled:
  - messages.content: str | list[block]  →  str
  - tool definitions: input_schema        →  parameters
  - tool results:     user content block  →  role=tool message
  - stop reasons:     stop/length/tool_calls mapping
  - streaming:        Anthropic SSE event names / structure
"""

from __future__ import annotations

import json
import uuid
from typing import Any, AsyncIterator

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from nexus.core.config import BackendConfig


def create_anthropic_router(backend: BackendConfig) -> APIRouter:
    router = APIRouter()

    def _oai_url() -> str:
        return backend.base_url.rstrip("/") + "/chat/completions"

    def _headers() -> dict[str, str]:
        return {"Authorization": f"Bearer {backend.api_key}"}

    # ── Content helpers ───────────────────────────────────────────────────────

    def _flatten(content: Any) -> str:
        """Flatten Anthropic content (str or block list) to a plain string."""
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            parts: list[str] = []
            for b in content:
                if not isinstance(b, dict):
                    continue
                t = b.get("type")
                if t == "text":
                    parts.append(b.get("text", ""))
                elif t == "tool_result":
                    c = b.get("content", "")
                    parts.append(c if isinstance(c, str) else json.dumps(c))
            return "\n".join(p for p in parts if p)
        return str(content or "")

    # ── Request translator ────────────────────────────────────────────────────

    def _to_oai_messages(messages: list, system: str | None) -> list[dict]:
        result: list[dict] = []
        if system:
            result.append({"role": "system", "content": system})

        for msg in messages:
            role    = msg.get("role", "user")
            content = msg.get("content", "")

            # user message with mixed blocks (tool results + text)
            if role == "user" and isinstance(content, list):
                tool_results = [b for b in content
                                if isinstance(b, dict) and b.get("type") == "tool_result"]
                text_blocks  = [b for b in content
                                if isinstance(b, dict) and b.get("type") == "text"]
                for tr in tool_results:
                    tc = tr.get("content", "")
                    result.append({
                        "role": "tool",
                        "tool_call_id": tr.get("tool_use_id", ""),
                        "content": tc if isinstance(tc, str) else json.dumps(tc),
                    })
                if text_blocks:
                    result.append({"role": "user", "content": _flatten(text_blocks)})

            # assistant message may contain tool_use blocks
            elif role == "assistant" and isinstance(content, list):
                text_parts  = [b for b in content
                                if isinstance(b, dict) and b.get("type") == "text"]
                tool_blocks = [b for b in content
                                if isinstance(b, dict) and b.get("type") == "tool_use"]
                oai: dict[str, Any] = {
                    "role": "assistant",
                    "content": _flatten(text_parts),
                }
                if tool_blocks:
                    oai["tool_calls"] = [
                        {
                            "id": tb.get("id", f"call_{uuid.uuid4().hex[:8]}"),
                            "type": "function",
                            "function": {
                                "name": tb.get("name", ""),
                                "arguments": json.dumps(tb.get("input", {})),
                            },
                        }
                        for tb in tool_blocks
                    ]
                result.append(oai)

            else:
                result.append({"role": role, "content": _flatten(content)})

        return result

    def _to_oai_tools(tools: list) -> list[dict]:
        return [
            {
                "type": "function",
                "function": {
                    "name": t.get("name", ""),
                    "description": t.get("description", ""),
                    "parameters": t.get("input_schema",
                                        {"type": "object", "properties": {}}),
                },
            }
            for t in tools
        ]

    def _to_oai_tool_choice(tc: Any) -> Any:
        if not isinstance(tc, dict):
            return tc
        typ = tc.get("type")
        if typ == "auto":   return "auto"
        if typ == "any":    return "required"
        if typ == "tool":   return {"type": "function",
                                    "function": {"name": tc.get("name", "")}}
        return "auto"

    # ── Response translator ───────────────────────────────────────────────────

    _STOP_MAP = {"stop": "end_turn", "length": "max_tokens", "tool_calls": "tool_use"}

    def _stop_reason(finish: str | None) -> str:
        return _STOP_MAP.get(finish or "stop", "end_turn")

    def _oai_to_anthropic(oai: dict, model: str) -> dict:
        choice  = (oai.get("choices") or [{}])[0]
        message = choice.get("message", {})
        content: list[dict] = []

        if message.get("content"):
            content.append({"type": "text", "text": message["content"]})

        for tc in message.get("tool_calls") or []:
            fn = tc.get("function", {})
            try:
                inp = json.loads(fn.get("arguments", "{}"))
            except json.JSONDecodeError:
                inp = {}
            content.append({
                "type": "tool_use",
                "id": tc.get("id", f"toolu_{uuid.uuid4().hex[:8]}"),
                "name": fn.get("name", ""),
                "input": inp,
            })

        usage = oai.get("usage", {})
        return {
            "id": f"msg_{uuid.uuid4().hex[:16]}",
            "type": "message",
            "role": "assistant",
            "content": content,
            "model": model,
            "stop_reason": _stop_reason(choice.get("finish_reason")),
            "stop_sequence": None,
            "usage": {
                "input_tokens":  usage.get("prompt_tokens", 0),
                "output_tokens": usage.get("completion_tokens", 0),
            },
        }

    # ── Streaming translator ──────────────────────────────────────────────────

    async def _stream(oai_resp: httpx.Response, model: str) -> AsyncIterator[str]:
        msg_id = f"msg_{uuid.uuid4().hex[:16]}"

        def sse(event: str, data: dict) -> str:
            return f"event: {event}\ndata: {json.dumps(data)}\n\n"

        yield sse("message_start", {
            "type": "message_start",
            "message": {
                "id": msg_id, "type": "message", "role": "assistant",
                "content": [], "model": model,
                "stop_reason": None, "stop_sequence": None,
                "usage": {"input_tokens": 0, "output_tokens": 0},
            },
        })

        # Always open a text block first; close it when tool calls appear.
        text_open = True
        yield sse("content_block_start", {
            "type": "content_block_start", "index": 0,
            "content_block": {"type": "text", "text": ""},
        })
        yield sse("ping", {"type": "ping"})

        tool_state: dict[int, dict] = {}   # oai index → {id, name, args}
        output_tokens = 0
        stop_reason   = "end_turn"

        try:
            async for line in oai_resp.aiter_lines():
                if not line.startswith("data: "):
                    continue
                raw = line[6:].strip()
                if raw == "[DONE]":
                    break
                try:
                    chunk = json.loads(raw)
                except json.JSONDecodeError:
                    continue

                choice = (chunk.get("choices") or [{}])[0]
                delta  = choice.get("delta", {})
                finish = choice.get("finish_reason")

                if "usage" in chunk:
                    output_tokens = chunk["usage"].get("completion_tokens", output_tokens)

                # Text delta
                text = delta.get("content")
                if text and text_open:
                    output_tokens += 1
                    yield sse("content_block_delta", {
                        "type": "content_block_delta", "index": 0,
                        "delta": {"type": "text_delta", "text": text},
                    })

                # Tool call deltas
                for tc in delta.get("tool_calls") or []:
                    idx       = tc.get("index", 0)
                    block_idx = idx + 1

                    if idx not in tool_state:
                        if text_open:
                            yield sse("content_block_stop",
                                      {"type": "content_block_stop", "index": 0})
                            text_open = False
                        tool_state[idx] = {"id": tc.get("id", ""), "name": "", "args": ""}
                        yield sse("content_block_start", {
                            "type": "content_block_start", "index": block_idx,
                            "content_block": {
                                "type": "tool_use",
                                "id": tc.get("id", ""),
                                "name": "", "input": {},
                            },
                        })

                    fn = tc.get("function", {})
                    if tc.get("id"):
                        tool_state[idx]["id"] = tc["id"]
                    if fn.get("name"):
                        tool_state[idx]["name"] += fn["name"]
                    if fn.get("arguments"):
                        tool_state[idx]["args"] += fn["arguments"]
                        yield sse("content_block_delta", {
                            "type": "content_block_delta", "index": block_idx,
                            "delta": {"type": "input_json_delta",
                                      "partial_json": fn["arguments"]},
                        })

                if finish:
                    stop_reason = _stop_reason(finish)
        finally:
            await oai_resp.aclose()

        # Close all open blocks
        if text_open:
            yield sse("content_block_stop", {"type": "content_block_stop", "index": 0})
        for idx in tool_state:
            yield sse("content_block_stop",
                      {"type": "content_block_stop", "index": idx + 1})

        yield sse("message_delta", {
            "type": "message_delta",
            "delta": {"stop_reason": stop_reason, "stop_sequence": None},
            "usage": {"output_tokens": output_tokens},
        })
        yield sse("message_stop", {"type": "message_stop"})

    # ── Endpoint ──────────────────────────────────────────────────────────────

    @router.post("/v1/messages")
    async def messages(request: Request):
        body   = await request.json()
        stream = body.get("stream", False)
        model  = body.get("model", backend.llm_model)

        oai_body: dict[str, Any] = {
            "model":     backend.llm_model,   # always use local model
            "messages":  _to_oai_messages(body.get("messages", []), body.get("system")),
            "max_tokens": body.get("max_tokens", 4096),
            "stream":    stream,
        }
        if body.get("temperature") is not None:
            oai_body["temperature"] = body["temperature"]
        if body.get("tools"):
            oai_body["tools"] = _to_oai_tools(body["tools"])
        if body.get("tool_choice"):
            oai_body["tool_choice"] = _to_oai_tool_choice(body["tool_choice"])

        # Always report the local model name back (not the Claude model Claude Code sent)
        local_model = backend.llm_model

        async with httpx.AsyncClient(timeout=backend.request_timeout) as client:
            if stream:
                oai_resp = await client.send(
                    client.build_request(
                        "POST", _oai_url(), json=oai_body, headers=_headers()
                    ),
                    stream=True,
                )
                return StreamingResponse(
                    _stream(oai_resp, local_model),
                    media_type="text/event-stream",
                )
            else:
                oai_resp = await client.post(
                    _oai_url(), json=oai_body, headers=_headers()
                )
                oai_resp.raise_for_status()
                return JSONResponse(_oai_to_anthropic(oai_resp.json(), local_model))

    # Anthropic SDK also hits /v1/models for listing — proxy to backend
    @router.get("/v1/models")
    async def list_models():
        import httpx
        from fastapi.responses import JSONResponse
        oai_url = backend.base_url.rstrip("/") + "/models"
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(
                    oai_url,
                    headers={"Authorization": f"Bearer {backend.api_key}"},
                )
                return JSONResponse(content=resp.json(), status_code=resp.status_code)
        except Exception:
            return {
                "object": "list",
                "data": [{"id": backend.llm_model, "object": "model",
                          "created": 0, "owned_by": "local"}],
            }

    # Claude Code calls this for token budget estimation — must return 200
    # or it falls into exponential-backoff retry loops on subsequent calls.
    @router.post("/v1/messages/count_tokens")
    async def count_tokens(request: Request):
        body = await request.json()
        # Rough estimate: 1 token ≈ 4 chars of combined message content
        text = " ".join(
            (m.get("content") or "") if isinstance(m.get("content"), str)
            else " ".join(b.get("text", "") for b in m.get("content", [])
                          if isinstance(b, dict) and b.get("type") == "text")
            for m in body.get("messages", [])
        )
        if body.get("system"):
            text += " " + (body["system"] if isinstance(body["system"], str) else "")
        return JSONResponse({"input_tokens": max(1, len(text) // 4)})

    return router
