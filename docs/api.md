# REST API Reference

Nexus exposes a FastAPI-based HTTP server for agents and tools that prefer REST over MCP.

## Start the Server

```bash
# Default project
nexus serve --port 8000

# Specific project
nexus serve --root /path/to/project --port 8000

# With streaming enabled (SSE)
nexus serve --root /path/to/project --port 8000 --stream
```

Base URL: `http://localhost:8000`

---

## Endpoints

### `GET /health`

Health check. Returns server status and backend connectivity.

**Response:**
```json
{
  "status": "ok",
  "version": "0.1.0",
  "backend": {
    "type": "lmstudio",
    "url": "http://localhost:1234/v1",
    "reachable": true
  },
  "index": {
    "project": "my-project",
    "total_nodes": 2259,
    "is_stale": false
  }
}
```

---

### `GET /search`

Hybrid semantic + keyword search. Returns ranked context chunks.

**Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `query` | string | required | Search query |
| `top_k` | int | 5 | Number of results |
| `project` | string | default | Project name |
| `kind` | string | "all" | Filter: `code`, `docs`, or `all` |

**Response:**
```json
{
  "query": "how does config loading work?",
  "results": [
    {
      "content": "# File: nexus/core/config.py | Symbol: ConfigLoader.parse_config\n\ndef parse_config(self, path: Path) -> NexusConfig:\n    ...",
      "score": 0.92,
      "source": {
        "file": "nexus/core/config.py",
        "start_line": 62,
        "end_line": 84,
        "symbol": "ConfigLoader.parse_config",
        "kind": "method"
      }
    }
  ],
  "query_time_ms": 23
}
```

---

### `GET /context`

Continue-compatible context provider endpoint. Returns results in Continue's expected format.

**Parameters:** Same as `/search`

**Response (Continue format):**
```json
{
  "content": [
    {
      "name": "nexus/core/config.py:62",
      "description": "ConfigLoader.parse_config (method)",
      "content": "def parse_config(self, path: Path) -> NexusConfig:\n    ..."
    }
  ]
}
```

---

### `POST /query`

Full RAG: retrieves context and generates an answer using the local LLM.

**Request body:**
```json
{
  "question": "How does the config system handle missing keys?",
  "top_k": 5,
  "project": "my-project",
  "stream": false
}
```

**Response:**
```json
{
  "answer": "The config system uses Pydantic validation with default values...",
  "sources": [
    {
      "file": "nexus/core/config.py",
      "line": 62,
      "symbol": "ConfigLoader.parse_config"
    }
  ],
  "context_used": 3,
  "generation_time_ms": 1842
}
```

**Streaming response** (`stream: true`):

Returns Server-Sent Events (SSE):
```
data: {"type": "context", "sources": [...]}
data: {"type": "token", "content": "The config"}
data: {"type": "token", "content": " system uses"}
data: {"type": "done", "generation_time_ms": 1842}
```

---

### `GET /symbols`

Find symbols by name.

**Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `name` | string | required | Symbol name (exact or partial) |
| `kind` | string | "any" | `function`, `class`, `method`, `interface`, `type`, `any` |
| `language` | string | — | Filter by language |
| `project` | string | default | Project name |

**Response:**
```json
{
  "symbols": [
    {
      "name": "parse_config",
      "qualified_name": "ConfigLoader.parse_config",
      "kind": "method",
      "language": "python",
      "file": "nexus/core/config.py",
      "start_line": 62,
      "end_line": 84,
      "signature": "def parse_config(self, path: Path) -> NexusConfig:",
      "docstring": "Load and validate YAML config from path.",
      "source": "def parse_config(self, path: Path) -> NexusConfig:\n    ..."
    }
  ]
}
```

---

### `GET /outline`

Get the structural outline of a file.

**Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `file` | string | required | File path relative to project root |
| `project` | string | default | Project name |

**Response:**
```json
{
  "file": "nexus/core/config.py",
  "language": "python",
  "symbols": [
    { "name": "NexusConfig", "kind": "class", "start_line": 10, "end_line": 45, "signature": "class NexusConfig:" },
    { "name": "ConfigLoader", "kind": "class", "start_line": 48, "end_line": 120, "signature": "class ConfigLoader:" },
    { "name": "ConfigLoader.parse_config", "kind": "method", "start_line": 62, "end_line": 84, "signature": "def parse_config(self, path: Path) -> NexusConfig:" }
  ]
}
```

---

### `GET /references`

Find all references to a symbol.

**Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `symbol` | string | required | Symbol name |
| `project` | string | default | Project name |

**Response:**
```json
{
  "symbol": "parse_config",
  "references": [
    {
      "file": "nexus/core/config.py",
      "line": 95,
      "context": "    return self.parse_config(config_path)",
      "in_symbol": "ConfigLoader.load"
    }
  ],
  "total": 3
}
```

---

### `GET /status`

Index status for a project.

**Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `project` | string | default | Project name |

**Response:**
```json
{
  "project": "my-project",
  "root_path": "/path/to/my-project",
  "index_path": "~/.nexus/indexes/my-project",
  "total_nodes": 2259,
  "code_nodes": 1847,
  "doc_nodes": 412,
  "languages": {
    "python": 89,
    "typescript": 41,
    "go": 12
  },
  "last_built": "2026-04-17T14:32:01Z",
  "last_modified": "2026-04-17T14:32:01Z",
  "is_stale": false,
  "backend": "lmstudio"
}
```

---

### `GET /projects`

List all available project indexes.

**Response:**
```json
{
  "projects": [
    {
      "name": "my-project",
      "root_path": "/path/to/my-project",
      "total_nodes": 2259,
      "last_built": "2026-04-17T14:32:01Z"
    }
  ]
}
```

---

### `POST /reindex`

Trigger incremental reindex.

**Request body:**
```json
{
  "project": "my-project",
  "force_full": false
}
```

**Response:**
```json
{
  "status": "started",
  "job_id": "reindex-20260417-143201"
}
```

---

## Error Responses

All errors follow this format:

```json
{
  "error": {
    "code": "INDEX_NOT_FOUND",
    "message": "No index found for project 'my-project'. Run: nexus index --root /path/to/my-project",
    "recoverable": true
  }
}
```

HTTP status codes:
| Code | Meaning |
|------|---------|
| 200 | Success |
| 400 | Bad request (missing or invalid parameters) |
| 404 | Project or resource not found |
| 503 | Backend unavailable |
| 500 | Internal server error |

---

## CORS

CORS is enabled for `localhost` origins by default (for browser-based agents):

```yaml
api:
  cors_origins:
    - "http://localhost:*"
    - "https://localhost:*"
```

Add additional origins in `config/nexus.yaml` if needed.

---

## Authentication

No authentication by default (local use only). To add a simple API key:

```yaml
api:
  api_key: "your-secret-key"   # set to enable, omit to disable
```

Then include in requests:
```
Authorization: Bearer your-secret-key
```
