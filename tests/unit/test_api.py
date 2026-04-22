"""Unit tests for the FastAPI REST server — no real backend needed."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch
from types import SimpleNamespace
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
async def test_agent_backfills_workspace_root_from_project_meta(tmp_path):
    app, project = _make_app(tmp_path)
    project_dir = tmp_path / "projects" / project
    meta = {
        "project": project,
        "root": str(tmp_path / "bound-workspace"),
        "last_indexed_at": "2026-04-21T00:00:00Z",
    }
    project_dir.mkdir(parents=True, exist_ok=True)
    (project_dir / "project.json").write_text(json.dumps(meta), encoding="utf-8")

    captured = {}

    async def fake_agent_stream(messages, model, cfg, *, workspace_root="", project="", task_id="", require_approval=False):
        captured["workspace_root"] = workspace_root
        captured["project"] = project
        yield b"data: {\"type\":\"done\"}\n\n"

    with patch("nexus.api.agent.agent_stream", fake_agent_stream):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/nexus/agent",
                json={"messages": [{"role": "user", "content": "inspect project"}], "project": project},
            )
            assert resp.status_code == 200
            async for _ in resp.aiter_text():
                pass

    assert captured["project"] == project
    assert captured["workspace_root"] == str(tmp_path / "bound-workspace")


@pytest.mark.asyncio
async def test_nexus_chat_forwards_explicit_model(tmp_path):
    app, project = _make_app(tmp_path)

    captured = {}

    class _FakeStreamContext:
        def __init__(self):
            self.status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def aiter_bytes(self):
            if False:
                yield b""
            return

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def stream(self, method, url, json=None, headers=None):
            captured["method"] = method
            captured["url"] = url
            captured["payload"] = json
            return _FakeStreamContext()

    with patch("nexus.api.server.httpx.AsyncClient", _FakeClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/nexus/chat",
                json={
                    "messages": [{"role": "user", "content": "hello"}],
                    "project": project,
                    "model": "chosen-model",
                    "stream": True,
                },
            )
            assert resp.status_code == 200
            async for _ in resp.aiter_text():
                pass

    assert captured["payload"]["model"] == "chosen-model"


@pytest.mark.asyncio
async def test_agent_endpoint_forwards_explicit_model(tmp_path):
    app, project = _make_app(tmp_path)
    captured = {}

    async def fake_agent_stream(messages, model, cfg, **kwargs):
        captured["model"] = model
        captured["kwargs"] = kwargs
        yield b"data: {\"type\":\"done\"}\n\n"

    with patch("nexus.api.agent.agent_stream", fake_agent_stream):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/nexus/agent",
                json={"messages": [{"role": "user", "content": "inspect"}], "project": project, "model": "chosen-agent"},
            )
            assert resp.status_code == 200
            async for _ in resp.aiter_text():
                pass

    assert captured["model"] == "chosen-agent"


@pytest.mark.asyncio
async def test_plan_endpoint_forwards_explicit_model(tmp_path):
    app, project = _make_app(tmp_path)
    captured = {}

    async def fake_plan_stream(messages, model, cfg, **kwargs):
        captured["model"] = model
        captured["kwargs"] = kwargs
        yield b"data: {\"type\":\"done\"}\n\n"

    with patch("nexus.api.agent.plan_stream", fake_plan_stream):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post(
                "/v1/nexus/plan",
                json={"messages": [{"role": "user", "content": "plan"}], "project": project, "model": "chosen-plan"},
            )
            assert resp.status_code == 200
            async for _ in resp.aiter_text():
                pass

    assert captured["model"] == "chosen-plan"


@pytest.mark.asyncio
async def test_ui_worktree_scopes_to_project_root(tmp_path):
    cfg = NexusConfig()
    cfg.storage.type = "simple"
    cfg.storage.path = str(tmp_path / "indexes")

    project = "sample"
    project_dir = cfg.storage_path(project)
    project_dir.mkdir(parents=True, exist_ok=True)
    project_root = tmp_path / "workspace" / "subproj"
    project_root.mkdir(parents=True, exist_ok=True)
    (project_dir / "project.json").write_text(
        json.dumps({"project": project, "root": str(project_root)}),
        encoding="utf-8",
    )

    from fastapi import FastAPI
    from nexus.ui.web import create_ui_router

    app = FastAPI()
    app.include_router(create_ui_router(cfg))

    repo_root = tmp_path / "workspace"

    def fake_run(args, capture_output=True, text=True, timeout=0, cwd=None):
        if args[:3] == ["git", "rev-parse", "--show-toplevel"]:
            assert cwd == str(project_root)
            return SimpleNamespace(returncode=0, stdout=str(repo_root))
        if args[:3] == ["git", "status", "--short"]:
            return SimpleNamespace(
                returncode=0,
                stdout=" M subproj/a.py\n?? subproj/new.py\n M other/b.py\n",
            )
        if args[:3] == ["git", "diff", "--numstat"]:
            return SimpleNamespace(
                returncode=0,
                stdout="5\t1\tsubproj/a.py\n-\t-\tsubproj/new.py\n2\t0\tother/b.py\n",
            )
        raise AssertionError(f"Unexpected subprocess call: {args}")

    with patch("nexus.ui.web.subprocess.run", side_effect=fake_run):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.get(f"/ui/api/worktree?project={project}")

    assert resp.status_code == 200
    data = resp.json()
    assert data["repo"] == str(repo_root)
    assert data["root"] == str(project_root)
    assert [f["path"] for f in data["files"]] == ["a.py", "new.py"]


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
