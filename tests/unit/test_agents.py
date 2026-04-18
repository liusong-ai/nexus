"""Unit tests for agent config generator."""

import json
from pathlib import Path

from nexus.core.config import NexusConfig
from nexus.agents.generator import generate_configs


def test_generate_configs_creates_files(tmp_path):
    cfg = NexusConfig()
    created = generate_configs(tmp_path, cfg)
    assert len(created) == 3
    for p in created:
        assert p.exists()


def test_claude_code_config_stdio(tmp_path):
    cfg = NexusConfig()
    cfg.mcp.transport = "stdio"
    generate_configs(tmp_path, cfg)
    data = json.loads((tmp_path / ".claude" / "mcp.json").read_text())
    server = data["mcpServers"]["nexus"]
    assert server["type"] == "stdio"
    assert "nexus.mcp.server" in server["args"]


def test_claude_code_config_http(tmp_path):
    cfg = NexusConfig()
    cfg.mcp.transport = "http"
    cfg.mcp.http_port = 3000
    generate_configs(tmp_path, cfg)
    data = json.loads((tmp_path / ".claude" / "mcp.json").read_text())
    server = data["mcpServers"]["nexus"]
    assert server["type"] == "http"
    assert "3000" in server["url"]


def test_continue_config(tmp_path):
    cfg = NexusConfig()
    cfg.api.port = 8000
    generate_configs(tmp_path, cfg)
    data = json.loads((tmp_path / ".continue" / "config.json").read_text())
    providers = data["contextProviders"]
    nexus_provider = next(p for p in providers if p["params"]["title"] == "Nexus")
    assert "8000" in nexus_provider["params"]["url"]


def test_continue_config_merges_existing(tmp_path):
    """Regenerating should not duplicate the Nexus provider."""
    cfg = NexusConfig()
    generate_configs(tmp_path, cfg)
    generate_configs(tmp_path, cfg)  # second run
    data = json.loads((tmp_path / ".continue" / "config.json").read_text())
    nexus_providers = [
        p for p in data["contextProviders"] if p.get("params", {}).get("title") == "Nexus"
    ]
    assert len(nexus_providers) == 1


def test_runtime_singleton(tmp_path):
    """get_runtime returns same object on repeated calls."""
    from nexus.runtime import get_runtime, reset_runtime
    reset_runtime()
    cfg = NexusConfig()
    cfg.storage.path = str(tmp_path)
    r1 = get_runtime(cfg)
    r2 = get_runtime()
    assert r1 is r2
    reset_runtime()
