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

Disabled by default for local use. To enable bearer token auth:

```yaml
api:
  api_key: "your-secret-key"
```

Include:

```http
Authorization: Bearer your-secret-key
```

---

## Endpoint Summary

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/health` | Backend health check |
| `GET` | `/v1/projects` | List project namespaces |
| `DELETE` | `/v1/projects/{name}` | Delete a project namespace |
| `GET` | `/v1/status/{project}` | Index stats for one project |
| `POST` | `/v1/search` | Hybrid semantic + BM25 search |
| `POST` | `/v1/context` | Prompt-ready retrieved context |
| `POST` | `/v1/index` | Trigger indexing |
| `GET` | `/v1/skills` | List available skills |
| `POST` | `/v1/skills/{category}/{name}/run` | Run one skill |
| `GET` | `/v1/memory` | List or semantic-search memories |
| `POST` | `/v1/memory` | Add a memory |
| `DELETE` | `/v1/memory/{memory_id}` | Delete a memory |
| `POST` | `/v1/nexus/chat` | RAG + memory augmented chat |
| `POST` | `/v1/nexus/agent` | Agent mode SSE stream |
| `POST` | `/v1/nexus/plan` | Plan mode SSE stream |
| `GET` | `/v1/models` | Proxy loaded backend models |
| `POST` | `/v1/chat/completions` | OpenAI-compatible chat proxy |

---

## Core Retrieval API

### `GET /v1/health`

Returns backend reachability:

```json
{
  "status": "ok",
  "backend": "lmstudio"
}
```

`status` is `"ok"` when the backend responds and `"degraded"` when it does not.

### `GET /v1/projects`

Returns all known project namespaces:

```json
{
  "projects": ["default", "my-app"]
}
```

### `DELETE /v1/projects/{name}`

Deletes a stored project namespace and evicts it from the runtime cache.

Response:

```json
{
  "deleted": "my-app"
}
```

`default` cannot be deleted.

### `GET /v1/status/{project}`

Returns index statistics plus last update time:

```json
{
  "project": "default",
  "vector_nodes": 2259,
  "bm25_nodes": 2259,
  "indexed_files": 134,
  "last_updated": "2026-04-19 10:42",
  "backend": "lmstudio",
  "storage": "chroma"
}
```

### `POST /v1/search`

Hybrid semantic + BM25 search.

Request:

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

Response:

```json
{
  "query": "how does config loading work?",
  "results": [
    {
      "file_path": "nexus/core/config.py",
      "qualified_name": "load_config",
      "kind": "function",
      "start_line": 45,
      "end_line": 67,
      "score": 0.0312,
      "text": "# [python] function: load_config\n..."
    }
  ]
}
```

### `POST /v1/context`

Returns search results preformatted for prompt injection.

Request:

```json
{
  "query": "how does config loading work?",
  "project": "default",
  "top_k": 5,
  "format": "markdown"
}
```

Supported formats:
- `markdown`
- `raw`

Response:

```json
{
  "query": "how does config loading work?",
  "context": "<context>\n### [1] function: load_config (nexus/core/config.py:45)\n...\n</context>",
  "result_count": 5
}
```

This endpoint is compatible with Continue's HTTP context provider.

### `POST /v1/index`

Triggers an index build for a directory.

Request:

```json
{
  "root": "/path/to/project",
  "project": "default",
  "rebuild": false
}
```

Response:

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

Set `rebuild: true` to force a full re-embed.

---

## Skills API

### `GET /v1/skills`

Optional query params:
- `category`
- `tag`

Response:

```json
{
  "skills": [
    {
      "slug": "engineering/code-review",
      "name": "code-review",
      "category": "engineering",
      "description": "Review code for bugs and regressions",
      "persona": "engineer",
      "tags": ["review"],
      "expose": ["slash_command", "mcp_tool"]
    }
  ],
  "categories": ["architect", "engineering", "product", "qa"]
}
```

### `POST /v1/skills/{category}/{name}/run`

Request:

```json
{
  "arguments": "review this module",
  "selection": "",
  "temperature": 0.7
}
```

Response:

```json
{
  "slug": "engineering/code-review",
  "result": "..."
}
```

---

## Memory API

### `GET /v1/memory`

Supports query params:
- `project`
- `type`
- `q`
- `limit`

When `q` is provided, Nexus performs semantic recall. Otherwise it returns recent matching memories.

Response:

```json
{
  "memories": [
    {
      "id": "mem_123",
      "content": "The user prefers concise answers.",
      "type": "preference",
      "project": "default",
      "tags": [],
      "created_at": "2026-04-19T10:25:00"
    }
  ],
  "count": 1
}
```

### `POST /v1/memory`

Request:

```json
{
  "content": "The user prefers concise answers.",
  "type": "preference",
  "project": "default",
  "tags": ["style"]
}
```

Response:

```json
{
  "id": "mem_123",
  "content": "The user prefers concise answers.",
  "type": "preference",
  "created_at": "2026-04-19T10:25:00"
}
```

### `DELETE /v1/memory/{memory_id}`

Response:

```json
{
  "deleted": "mem_123"
}
```

---

## Nexus Native Chat API

### `POST /v1/nexus/chat`

Chat endpoint that augments the conversation with retrieved code context and semantically recalled memories before forwarding to the configured backend.

Request:

```json
{
  "messages": [
    {"role": "user", "content": "Explain the config system"}
  ],
  "model": "qwen2.5-coder-7b-instruct",
  "project": "default",
  "use_rag": true,
  "use_memory": true,
  "stream": true
}
```

Behavior:
- `use_rag`: inject top code/document context for the latest user message
- `use_memory`: inject semantically relevant memories
- `stream`: when true, returns backend SSE chunks directly

### `POST /v1/nexus/agent`

Agent mode endpoint. Accepts:

```json
{
  "messages": [
    {"role": "user", "content": "Find the auth bug and explain it"}
  ],
  "model": "qwen2.5-coder-7b-instruct"
}
```

Returns SSE events produced by the autonomous tool loop.

### `POST /v1/nexus/plan`

Plan mode endpoint. Accepts the same request body as `/v1/nexus/agent` and returns SSE events for:
- generated plan
- step start
- step completion
- final output

---

## OpenAI-Compatible Proxy API

### `GET /v1/models`

Returns the backend model list when available, with a fallback to the configured default model.

### `POST /v1/chat/completions`

OpenAI-compatible passthrough endpoint.

Request:

```json
{
  "model": "qwen2.5-coder-7b-instruct",
  "messages": [
    {"role": "user", "content": "Explain the config system"}
  ],
  "stream": false,
  "temperature": 0.7
}
```

When `stream: true`, the endpoint returns standard OpenAI-style SSE chunks and a final `data: [DONE]`.

---

## Error Responses

```json
{
  "detail": "Invalid API key"
}
```

Common status codes:
- `400` invalid request body or protected operation
- `401` missing or invalid API key
- `404` missing project, memory, or skill
- `500` backend or internal server failure

---

## CORS

CORS is enabled for configured local origins.

```yaml
api:
  cors_origins:
    - "http://localhost:3000"
    - "http://127.0.0.1:5173"
```
