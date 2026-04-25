from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from nexus.api.anthropic_proxy import create_anthropic_router
from nexus.core.config import BackendConfig


class _FakeResponse:
    def __init__(self, payload: dict, status_code: int = 200):
        self._payload = payload
        self.status_code = status_code

    def json(self) -> dict:
        return self._payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


@pytest.mark.asyncio
async def test_messages_proxy_forwards_explicit_model():
    backend = BackendConfig(
        type="lmstudio",
        base_url="http://localhost:1234/v1",
        api_key="secret",
        llm_model="qwen/qwen3.6-35b-a3b",
    )
    app = FastAPI()
    app.include_router(create_anthropic_router(backend))

    captured = {}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, json=None, headers=None):
            captured["url"] = url
            captured["json"] = json
            captured["headers"] = headers
            return _FakeResponse(
                {
                    "choices": [{"message": {"content": "ok"}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                }
            )

    with patch("nexus.api.anthropic_proxy.httpx.AsyncClient", _FakeClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/messages",
                json={
                    "model": "openai/gpt-oss-20b",
                    "messages": [{"role": "user", "content": "Hello"}],
                },
            )

    assert resp.status_code == 200
    body = resp.json()
    assert captured["json"]["model"] == "openai/gpt-oss-20b"
    assert body["model"] == "openai/gpt-oss-20b"


@pytest.mark.asyncio
async def test_messages_proxy_falls_back_to_backend_default_model():
    backend = BackendConfig(
        type="lmstudio",
        base_url="http://localhost:1234/v1",
        api_key="secret",
        llm_model="qwen/qwen3.6-35b-a3b",
    )
    app = FastAPI()
    app.include_router(create_anthropic_router(backend))

    captured = {}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, json=None, headers=None):
            captured["json"] = json
            return _FakeResponse(
                {
                    "choices": [{"message": {"content": "ok"}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                }
            )

    with patch("nexus.api.anthropic_proxy.httpx.AsyncClient", _FakeClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/messages",
                json={"messages": [{"role": "user", "content": "Hello"}]},
            )

    assert resp.status_code == 200
    assert captured["json"]["model"] == "qwen/qwen3.6-35b-a3b"
    assert resp.json()["model"] == "qwen/qwen3.6-35b-a3b"


@pytest.mark.asyncio
async def test_messages_proxy_reports_explicit_model_in_streaming_mode():
    backend = BackendConfig(
        type="lmstudio",
        base_url="http://localhost:1234/v1",
        api_key="secret",
        llm_model="qwen/qwen3.6-35b-a3b",
    )
    app = FastAPI()
    app.include_router(create_anthropic_router(backend))

    captured = {}

    class _FakeStreamResponse:
        async def aiter_lines(self):
            yield 'data: {"choices":[{"delta":{"content":"hi"}}]}'
            yield "data: [DONE]"

        async def aclose(self):
            return None

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def build_request(self, method, url, json=None, headers=None):
            captured["method"] = method
            captured["url"] = url
            captured["json"] = json
            captured["headers"] = headers
            return object()

        async def send(self, request, stream=False):
            return _FakeStreamResponse()

    with patch("nexus.api.anthropic_proxy.httpx.AsyncClient", _FakeClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/messages",
                json={
                    "model": "openai/gpt-oss-20b",
                    "messages": [{"role": "user", "content": "Hello"}],
                    "stream": True,
                },
            )

            assert resp.status_code == 200
            text = await resp.aread()

    assert captured["json"]["model"] == "openai/gpt-oss-20b"
    assert b'"model": "openai/gpt-oss-20b"' in text
