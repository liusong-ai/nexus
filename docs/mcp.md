# MCP Server

## Overview

Nexus exposes its capabilities as a Model Context Protocol (MCP) server. MCP is the standard protocol supported by Claude Code, Cline, Roo Code, and other modern AI agents.

The Nexus MCP server provides **9 tools** across 4 categories:

| Category | Tools |
|----------|-------|
| **Search** | `search`, `search_code` |
| **Symbols** | `lookup_symbol`, `get_file_outline`, `find_references` |
| **Context** | `get_context`, `get_related_context` |
| **Management** | `index_status`, `list_projects`, `trigger_reindex`, `health_check` |

---

## Quick Start

### Claude Code (stdio)

Add to `.claude/mcp.json` in your project (or run `nexus init`):

```json
{
  "mcpServers": {
    "nexus": {
      "type": "stdio",
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {}
    }
  }
}
```

### HTTP transport

```bash
nexus mcp --transport http --port 3000
```

Connect via `http://localhost:3000`.

### Auto-generate config

```bash
nexus init /path/to/your/project
```

Writes `.claude/mcp.json`, `.continue/config.json`, and `.cursor/mcp.json` in one command.

---

## Transport Modes

### stdio (recommended for local agents)

No port conflicts, no network required. The MCP server process is managed by the agent.

```yaml
# config/nexus.yaml
mcp:
  transport: stdio
  prewarm: false   # set true to load index on startup
```

### HTTP

For remote agents or when a persistent server process is preferred.

```yaml
mcp:
  transport: http
  http_port: 3000
```

---

## Tools Reference

### Search Tools

#### `search`

Hybrid semantic + keyword search across the entire knowledge base.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `query` | string | required | Natural-language or keyword query |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `5` | Maximum results |

**Returns:** `list[dict]` — each item contains `id`, `score`, `text`, `file_path`, `kind`, `name`, `qualified_name`, `start_line`, `end_line`.

**Example:**
```
search("how does the config system work?")
→ Returns top 5 chunks from config-related files
```

---

#### `search_code`

Search specifically for code symbols with optional language and kind filters.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `query` | string | required | Code-specific query |
| `language` | string\|null | `null` | Filter: `python`, `typescript`, `go`, etc. |
| `kind` | string\|null | `null` | Filter: `function`, `method`, `class`, `struct` |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `5` | Maximum results |

---

### Symbol Tools

#### `lookup_symbol`

Look up a code symbol by exact or partial name.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `name` | string | required | Exact or partial symbol name |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `5` | Maximum results |

**Example:**
```
lookup_symbol("parse_config")
→ Returns ConfigLoader.parse_config, parse_config_file, etc.
```

---

#### `get_file_outline`

Return all symbols in a file with their line numbers and signatures.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `file_path` | string | required | Relative or absolute path |
| `project` | string | `"default"` | Project namespace |

**Returns:** List of `{name, kind, start_line, end_line, signature, file_path}`.

---

#### `find_references`

Find code that references or uses a given symbol name.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `symbol_name` | string | required | Symbol name to search for |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `10` | Maximum results |

---

### Context Tools

#### `get_context`

Retrieve a context window formatted for LLM prompt injection.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `query` | string | required | What the agent needs context for |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `5` | Number of context chunks |
| `format` | string | `"markdown"` | `"markdown"` or `"raw"` |

**Returns:** Formatted string ready to insert into a system or user prompt.

**Markdown output example:**
```
<context>
### [1] function: parse_config  (nexus/core/config.py:62)
def parse_config(path: Path) -> NexusConfig:
    ...
</context>
```

---

#### `get_related_context`

Return code and docs related to a given file.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `file_path` | string | required | File to find related context for |
| `project` | string | `"default"` | Project namespace |
| `top_k` | int | `5` | Maximum results |

---

### Management Tools

#### `index_status`

Return statistics about the current index.

**Returns:**
```json
{
  "project": "default",
  "vector_nodes": 2259,
  "bm25_nodes": 2259,
  "indexed_files": 134,
  "backend": "lmstudio",
  "storage": "chroma",
  "embed_model": "nomic-embed-text-v1.5"
}
```

---

#### `list_projects`

List all available project namespaces.

**Returns:** `list[str]` — e.g. `["default", "my-app", "another-project"]`

---

#### `trigger_reindex`

Trigger a full index build for a directory.

**Parameters:**

| Name | Type | Default | Description |
|------|------|---------|-------------|
| `root` | string | required | Directory to index |
| `project` | string | `"default"` | Project namespace |
| `rebuild` | bool | `false` | Force full rebuild |

**Returns:**
```json
{
  "files_scanned": 210,
  "files_indexed": 134,
  "files_skipped": 76,
  "nodes_added": 2259,
  "nodes_removed": 0,
  "errors": []
}
```

---

#### `health_check`

Check that the backend LLM/embedding service is reachable.

**Returns:**
```json
{
  "backend": "lmstudio",
  "base_url": "http://localhost:1234/v1",
  "healthy": true
}
```

---

## Error Handling

Unrecoverable backend errors surface as MCP tool errors with descriptive messages. Recoverable conditions (empty results, backend degraded) return empty lists or `healthy: false` without raising.

---

## Cold Start

The MCP server loads the index lazily on first tool call. To pre-warm:

```yaml
mcp:
  prewarm: true
```

Or pass `--prewarm` on the command line:

```bash
python -m nexus.mcp.server --prewarm
```

---

## Multiple Projects

Run one server instance and pass `project` per call, or run multiple server processes each pointing to different configs:

```json
{
  "mcpServers": {
    "nexus-frontend": {
      "type": "stdio",
      "command": "python",
      "args": ["-m", "nexus.mcp.server", "--config", "/path/to/frontend/nexus.yaml"]
    },
    "nexus-backend": {
      "type": "stdio",
      "command": "python",
      "args": ["-m", "nexus.mcp.server", "--config", "/path/to/backend/nexus.yaml"]
    }
  }
}
```
