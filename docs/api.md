# REST API Reference

Nexus exposes a FastAPI-based HTTP server for agents and tools that prefer REST over MCP.

## Start the Server

```bash
nexus serve                         # default host/port from nexus.yaml
nexus serve --host 0.0.0.0 --port 8000
nexus serve --config /path/to/nexus.yaml
```

Or directly:

```bash
python -m nexus.api.server
```

Base URL: `http://localhost:8000`

---

## Authentication

Disabled by default (local use). To enable API key auth:

```yaml
# config/nexus.yaml
api:
  api_key: "your-secret-key"
```

Include in requests:
```
Authorization: Bearer your-secret-key
```

---

## Endpoints

### `GET /v1/health`

Health check. Returns backend reachability status.

**Response:**
```json
{
  "status": "ok",
  "backend": "lmstudio"
}
```

`status` is `"ok"` when the backend responds, `"degraded"` when unreachable.

---

### `GET /v1/projects`

List all available project namespaces.

**Response:**
```json
{
  "projects": ["default", "my-app", "another-project"]
}
```

---

### `GET /v1/status/{project}`

Index statistics for a project.

**Response:**
```json
{
  "project": "default",
  "vector_nodes": 2259,
  "bm25_nodes": 2259,
  "indexed_files": 134,
  "backend": "lmstudio",
  "storage": "chroma"
}
```

---

### `POST /v1/search`

Hybrid semantic + BM25 search. Returns ranked results.

**Request:**
```json
{
  "query": "how does config loading work?",
  "project": "default",
  "top_k": 5,
  "language": "python",
  "kind": "function"
}
```

`language` and `kind` are optional post-retrieval filters.

**Response:**
```json
{
  "query": "how does config loading work?",
  "results": [
    {
      "id": "a3f9b2c1",
      "score": 0.0312,
      "text": "# [python] function: load_config\n...",
      "file_path": "nexus/core/config.py",
      "name": "load_config",
      "qualified_name": "load_config",
      "kind": "function",
      "start_line": 45,
      "end_line": 67
    }
  ]
}
```

---

### `POST /v1/context`

Retrieve formatted context for LLM prompt injection.

**Request:**
```json
{
  "query": "how does config loading work?",
  "project": "default",
  "top_k": 5,
  "format": "markdown"
}
```

`format` options: `"markdown"` (default) or `"raw"`.

**Response:**
```json
{
  "query": "how does config loading work?",
  "context": "<context>\n### [1] function: load_config  (nexus/core/config.py:45)\n...\n</context>",
  "result_count": 5
}
```

Compatible with Continue's HTTP context provider — point `.continue/config.json` at `/v1/context`.

---

### `POST /v1/index`

Trigger an index build for a directory.

**Request:**
```json
{
  "root": "/path/to/project",
  "project": "default",
  "rebuild": false
}
```

Set `rebuild: true` to force a full re-embed (ignores manifest).

**Response:**
```json
{
  "project": "default",
  "root": "/path/to/project",
  "files_scanned": 210,
  "files_indexed": 134,
  "nodes_added": 2259,
  "errors": []
}
```

---

### `POST /v1/chat/completions`

OpenAI-compatible completion endpoint. Useful for tools that speak the OpenAI API format.

**Request:**
```json
{
  "model": "nexus",
  "messages": [
    {"role": "user", "content": "Explain the config system"}
  ],
  "stream": false,
  "temperature": 0.7
}
```

**Response (non-streaming):**
```json
{
  "id": "chatcmpl-a3f9b2c1",
  "object": "chat.completion",
  "created": 1745000000,
  "model": "nexus",
  "choices": [
    {
      "index": 0,
      "message": {"role": "assistant", "content": "The config system..."},
      "finish_reason": "stop"
    }
  ]
}
```

**Streaming** (`"stream": true`):

Returns Server-Sent Events:
```
data: {"id":"chatcmpl-...","choices":[{"delta":{"content":"The "},...}]}
data: {"id":"chatcmpl-...","choices":[{"delta":{"content":"config "},...}]}
data: {"id":"chatcmpl-...","choices":[{"delta":{},"finish_reason":"stop"}]}
data: [DONE]
```

---

## Error Responses

```json
{
  "detail": "Invalid API key"
}
```

HTTP status codes:

| Code | Meaning |
|------|---------|
| 200 | Success |
| 400 | Bad request — invalid parameters |
| 401 | Unauthorized — API key required |
| 422 | Validation error — request body schema mismatch |
| 500 | Internal server error |

---

## CORS

Enabled for `http://localhost:*` by default. Add origins in `nexus.yaml`:

```yaml
api:
  cors_origins:
    - "http://localhost:*"
    - "https://my-agent.internal"
```
