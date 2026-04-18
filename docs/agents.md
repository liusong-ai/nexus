# Agent Integration

Nexus integrates with all major AI coding agents via MCP (stdio) or REST API. This document covers setup for each agent.

---

## Auto-Setup (Recommended)

The fastest way to set up all agents at once:

```bash
nexus init --root /path/to/your/project
```

This generates config files for all supported agents:
```
/path/to/your/project/
├── .claude/
│   └── mcp_settings.json       # Claude Code
├── .cline/
│   └── mcp_settings.json       # Cline
├── .roo/
│   └── mcp_settings.json       # Roo Code
└── .continue/
    └── config.json             # CONTINUE (partial — see CONTINUE section)
```

---

## Claude Code

**Protocol**: MCP stdio
**Integration quality**: Native — Claude Code has first-class MCP support

### Auto-setup

```bash
nexus init --root /path/to/project
```

Then open the project in Claude Code. Nexus tools appear automatically in the tool list.

### Manual setup

Create or edit `/path/to/project/.claude/mcp_settings.json`:

```json
{
  "mcpServers": {
    "nexus": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {
        "NEXUS_PROJECT": "/path/to/project",
        "NEXUS_CONFIG": "/path/to/nexus/config/nexus.yaml"
      }
    }
  }
}
```

### Available Tools in Claude Code

After connecting, Claude Code can call:
- `nexus:search_knowledge` — semantic search
- `nexus:find_symbol` — exact symbol lookup
- `nexus:get_file_outline` — file structure
- `nexus:find_references` — symbol usage
- `nexus:ask_knowledge_base` — Q&A with context
- `nexus:get_index_status` — index health check
- `nexus:trigger_reindex` — update stale index

### Recommended Usage Pattern

Claude Code works best when Nexus is used for **context gathering** before code changes:
```
User: "Refactor the authentication module"
Claude: [calls nexus:search_knowledge("authentication module")]
        [calls nexus:get_file_outline("auth/handler.py")]
        → now has precise context before making edits
```

---

## Codex CLI

**Protocol**: MCP stdio
**Integration quality**: Native MCP support

### Setup

```bash
nexus init --root /path/to/project
```

Or manually create `~/.codex/config.json`:

```json
{
  "mcpServers": [
    {
      "name": "nexus",
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {
        "NEXUS_PROJECT": "/path/to/project"
      }
    }
  ]
}
```

### Per-project Config

Create `.codex/config.json` in your project root:
```json
{
  "mcpServers": [
    {
      "name": "nexus",
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {
        "NEXUS_PROJECT": "${workspaceFolder}"
      }
    }
  ]
}
```

---

## Cline

**Protocol**: MCP stdio
**Integration quality**: Full MCP support, tool results displayed inline

### Auto-setup

```bash
nexus init --root /path/to/project
```

Generates `.cline/mcp_settings.json`.

### Manual Setup

In VS Code, open Cline settings → MCP Servers → Add:

```json
{
  "nexus": {
    "command": "python",
    "args": ["-m", "nexus.mcp.server"],
    "env": {
      "NEXUS_PROJECT": "/path/to/project"
    },
    "disabled": false,
    "alwaysAllow": [
      "search_knowledge",
      "find_symbol",
      "get_file_outline",
      "find_references",
      "get_index_status"
    ]
  }
}
```

Setting `alwaysAllow` for read-only tools avoids confirmation prompts.

### Global Config (all projects)

To share one Nexus instance across projects, use the `project` parameter:

```json
{
  "nexus": {
    "command": "python",
    "args": ["-m", "nexus.mcp.server", "--multi-project"],
    "alwaysAllow": ["search_knowledge", "find_symbol", "get_file_outline", "find_references", "get_index_status"]
  }
}
```

Then pass `project` parameter in each tool call, or set `NEXUS_DEFAULT_PROJECT` env var.

---

## Roo Code

**Protocol**: MCP stdio
**Integration quality**: Full MCP support

### Auto-setup

```bash
nexus init --root /path/to/project
```

Generates `.roo/mcp_settings.json`.

### Manual Setup

In VS Code with Roo Code, open MCP Settings and add:

```json
{
  "mcpServers": {
    "nexus": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {
        "NEXUS_PROJECT": "/path/to/project"
      }
    }
  }
}
```

Roo Code supports per-mode MCP configuration. You can enable Nexus only for Code and Architect modes:

```json
{
  "mcpServers": {
    "nexus": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": { "NEXUS_PROJECT": "/path/to/project" },
      "enabledModes": ["code", "architect"]
    }
  }
}
```

---

## CONTINUE

**Protocol**: MCP stdio + HTTP Context Provider
**Integration quality**: Strong — two integration modes available

CONTINUE supports both MCP (for tool use in agent mode) and HTTP context providers (for `@` mentions in chat). Use both for the best experience.

### Mode 1: HTTP Context Provider (`@Nexus` mentions)

Start the Nexus REST API:
```bash
nexus serve --root /path/to/project --port 8000
```

Add to `~/.continue/config.json`:
```json
{
  "contextProviders": [
    {
      "name": "http",
      "params": {
        "url": "http://localhost:8000/context",
        "title": "nexus",
        "description": "Local knowledge base — code and documentation",
        "displayTitle": "Nexus"
      }
    }
  ]
}
```

Usage in Continue chat: type `@Nexus how does auth work?`

### Mode 2: MCP (agent tool use)

Add to `~/.continue/config.json`:
```json
{
  "experimental": {
    "modelContextProtocolServers": [
      {
        "transport": {
          "type": "stdio",
          "command": "python",
          "args": ["-m", "nexus.mcp.server"],
          "env": {
            "NEXUS_PROJECT": "/path/to/project"
          }
        }
      }
    ]
  }
}
```

### Combined Config (both modes)

```json
{
  "contextProviders": [
    {
      "name": "http",
      "params": {
        "url": "http://localhost:8000/context",
        "title": "nexus",
        "displayTitle": "Nexus KB"
      }
    }
  ],
  "experimental": {
    "modelContextProtocolServers": [
      {
        "transport": {
          "type": "stdio",
          "command": "python",
          "args": ["-m", "nexus.mcp.server"],
          "env": { "NEXUS_PROJECT": "/path/to/project" }
        }
      }
    ]
  }
}
```

---

## Custom Agents (REST API)

Any agent that can make HTTP requests can use Nexus via the REST API:

```bash
nexus serve --port 8000
```

```python
import httpx

# Semantic search
resp = httpx.get("http://localhost:8000/search", params={
    "query": "how does config loading work?",
    "top_k": 5
})
results = resp.json()["results"]

# Symbol lookup
resp = httpx.get("http://localhost:8000/symbols", params={
    "name": "parse_config"
})
```

See [REST API Reference](api.md) for full documentation.

---

## Troubleshooting

### MCP server not appearing in agent

1. Check Python path: `which python` — must be the Python where Nexus is installed
2. Check config path: ensure `NEXUS_CONFIG` points to a valid `nexus.yaml`
3. Check project path: ensure `NEXUS_PROJECT` points to an indexed directory
4. Run manually to see errors: `python -m nexus.mcp.server`

### First query is slow

Expected behavior — the index loads on first call (~1-3s). Use `--prewarm` flag:
```json
"args": ["-m", "nexus.mcp.server", "--prewarm"]
```

### Index is stale

Check status: `nexus status --root /path/to/project`

If stale, update: `nexus index --root /path/to/project`

Or from MCP: call `trigger_reindex` tool.

### Backend connection error

Ensure your backend is running:
- LM Studio: check the Local Server tab is active
- mlx-lm: run `mlx_lm.server --model ...`
- Ollama: run `ollama serve`

Check the URL in `config/nexus.yaml` matches the running server.
