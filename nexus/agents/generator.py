"""Agent config file generator.

Produces ready-to-use config snippets for:
  - Claude Code  (.claude/mcp.json)
  - Continue     (.continue/config.json)
  - Cursor       (.cursor/mcp.json)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from nexus.core.config import NexusConfig


def generate_configs(root: Path, config: NexusConfig) -> list[Path]:
    """Write agent config files into *root* and return created paths."""
    created: list[Path] = []
    created.append(_claude_code(root, config))
    created.append(_continue_config(root, config))
    created.append(_cursor_config(root, config))
    return created


def _claude_code(root: Path, config: NexusConfig) -> Path:
    """Generate .claude/mcp.json for Claude Code integration."""
    path = root / ".claude" / "mcp.json"
    path.parent.mkdir(parents=True, exist_ok=True)

    transport = config.mcp.transport
    if transport == "http":
        server_entry = {
            "nexus": {
                "type": "http",
                "url": f"http://localhost:{config.mcp.http_port}/mcp",
            }
        }
    else:
        server_entry = {
            "nexus": {
                "type": "stdio",
                "command": sys.executable,
                "args": ["-m", "nexus.mcp.server"],
                "env": {},
            }
        }

    content = {"mcpServers": server_entry}
    path.write_text(json.dumps(content, indent=2))
    return path


def _continue_config(root: Path, config: NexusConfig) -> Path:
    """Generate .continue/config.json for Continue extension."""
    path = root / ".continue" / "config.json"
    path.parent.mkdir(parents=True, exist_ok=True)

    content = {
        "contextProviders": [
            {
                "name": "http",
                "params": {
                    "url": f"http://{config.api.host}:{config.api.port}/v1/context",
                    "title": "Nexus",
                    "description": "Local RAG context from Nexus",
                    "displayTitle": "Nexus Context",
                },
            }
        ]
    }
    # Merge with existing config if present
    if path.exists():
        try:
            existing = json.loads(path.read_text())
            providers = existing.get("contextProviders", [])
            providers = [p for p in providers if p.get("params", {}).get("title") != "Nexus"]
            providers.append(content["contextProviders"][0])
            existing["contextProviders"] = providers
            content = existing
        except (json.JSONDecodeError, KeyError):
            pass

    path.write_text(json.dumps(content, indent=2))
    return path


def _cursor_config(root: Path, config: NexusConfig) -> Path:
    """Generate .cursor/mcp.json for Cursor IDE."""
    path = root / ".cursor" / "mcp.json"
    path.parent.mkdir(parents=True, exist_ok=True)

    if config.mcp.transport == "http":
        server_entry = {
            "nexus": {
                "url": f"http://localhost:{config.mcp.http_port}/mcp",
            }
        }
    else:
        server_entry = {
            "nexus": {
                "command": sys.executable,
                "args": ["-m", "nexus.mcp.server"],
            }
        }

    content = {"mcpServers": server_entry}
    path.write_text(json.dumps(content, indent=2))
    return path
