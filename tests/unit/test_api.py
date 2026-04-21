"""Unit tests for the FastAPI REST server — no real backend needed."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch
import json
import pytest
from httpx import AsyncClient, ASGITransport

from nexus.core.config import NexusConfig
from nexus.runtime import reset_runtime


@pytest.fixture(autouse=True)
def reset_rt():
    """Ensure the runtime singleton is fresh for each test."""
    reset_runtime()
    yield
    reset_runtime()


def _make_app(tmp_path):
    cfg = NexusConfig()
    cfg.storage.type = "simple"
    cfg.storage.path = str(tmp_path)
    cfg.backend.type = "lmstudio"

    from nexus.runtime import get_runtime
    rt = get_runtime(cfg)

    # Patch the backend so no network calls happen
    mock_backend = MagicMock()
    mock_backend.health_check = AsyncMock(return_value=True)
    mock_backend.complete = AsyncMock(return_value="Hello from mock!")
    mock_backend.embed_in_batches = AsyncMock(return_value=[[0.1, 0.2, 0.3, 0.4]])
    rt._backend = mock_backend

    project_name = "sample"

    # Patch project search
    for ctx_name in [project_name]:
        ctx = rt.project(ctx_name)
        ctx.search = AsyncMock(return_value=[
            {
                "id": "abc123",
                "score": 0.95,
                "text": "def hello(): pass",
                "file_path": "hello.py",
                "name": "hello",
                "qualified_name": "hello",
                "kind": "function",
                "start_line": 1,
                "end_line": 2,
            }
        ])
    project_dir = tmp_path / "projects" / project_name
    project_dir.mkdir(parents=True, exist_ok=True)
    (project_dir / "manifest.json").write_text(json.dumps([{"path": "hello.py"}]), encoding="utf-8")

    from nexus.api.server import create_app
    return create_app(cfg), project_name


@pytest.mark.asyncio
async def test_health(tmp_path):
    app, _project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get("/v1/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_search(tmp_path):
    app, project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/v1/search", json={"project": project, "query": "hello function", "top_k": 3})
    assert resp.status_code == 200
    data = resp.json()
    assert "results" in data
    assert len(data["results"]) >= 1
    assert data["results"][0]["name"] == "hello"


@pytest.mark.asyncio
async def test_context(tmp_path):
    app, project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/v1/context", json={"project": project, "query": "hello", "format": "markdown"})
    assert resp.status_code == 200
    data = resp.json()
    assert "<context>" in data["context"]
    assert data["result_count"] >= 1


@pytest.mark.asyncio
async def test_context_raw(tmp_path):
    app, project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/v1/context", json={"project": project, "query": "hello", "format": "raw"})
    assert resp.status_code == 200
    assert "def hello" in resp.json()["context"]


@pytest.mark.asyncio
async def test_status(tmp_path):
    app, project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get(f"/v1/status/{project}")
    assert resp.status_code == 200
    data = resp.json()
    assert "vector_nodes" in data
    assert data["project"] == project


@pytest.mark.asyncio
async def test_list_projects(tmp_path):
    app, project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get("/v1/projects")
    assert resp.status_code == 200
    assert project in resp.json()["projects"]


@pytest.mark.asyncio
async def test_chat_completion(tmp_path):
    app, _project = _make_app(tmp_path)
    payload = {
        "model": "nexus",
        "messages": [{"role": "user", "content": "Hello!"}],
        "stream": False,
    }
    mock_response = MagicMock()
    mock_response.json.return_value = {"choices": [{"message": {"content": "Hello from mock!"}}]}
    mock_response.status_code = 200
    with patch("nexus.api.server.httpx.AsyncClient.post", new=AsyncMock(return_value=mock_response)):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post("/v1/chat/completions", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["choices"][0]["message"]["content"] == "Hello from mock!"


@pytest.mark.asyncio
async def test_index_rejects_invalid_root(tmp_path):
    app, _project = _make_app(tmp_path)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/v1/index", json={"project": "localrag", "root": str(tmp_path / "missing-root")})
    assert resp.status_code == 400
    assert "does not exist" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_api_key_auth(tmp_path):
    cfg = NexusConfig()
    cfg.storage.type = "simple"
    cfg.storage.path = str(tmp_path)
    cfg.api.api_key = "secret-key"

    from nexus.runtime import get_runtime
    rt = get_runtime(cfg)
    rt._backend = MagicMock()
    rt._backend.health_check = AsyncMock(return_value=True)

    from nexus.api.server import create_app
    app = create_app(cfg)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # No key → 401
        resp = await ac.get("/v1/projects")
        assert resp.status_code == 401

        # Wrong key → 401
        resp = await ac.get("/v1/projects", headers={"Authorization": "Bearer wrong"})
        assert resp.status_code == 401

        # Correct key → 200
        resp = await ac.get("/v1/projects", headers={"Authorization": "Bearer secret-key"})
        assert resp.status_code == 200
