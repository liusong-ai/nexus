# MCP Server

## Overview

Nexus exposes its capabilities as a Model Context Protocol (MCP) server. MCP is the standard protocol supported by Claude Code, Cline, Roo Code, and other modern AI agents.

The Nexus MCP server provides **8 tools** across 3 categories:
- **Search** — find relevant knowledge
- **Code** — precise symbol and structure queries
- **Management** — index control and status

---

## Transport Modes

### stdio (local agents)

For agents running on the same machine. No port conflicts, no network required.

```json
{
  "mcpServers": {
    "nexus": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": {
        "NEXUS_PROJECT": "/path/to/your/project"
      }
    }
  }
}
```

### HTTP (remote or browser-based agents)

```bash
nexus serve --mcp --port 3000
```

Connect via `http://localhost:3000/mcp`.

---

## Tools Reference

### Search Tools

#### `search_knowledge`

Hybrid semantic + keyword search across the knowledge base. Returns relevant context chunks with source metadata.

**When to use**: General questions about the codebase — architecture, how something works, where a feature is implemented.

```typescript
search_knowledge(
  query: string,           // natural language query
  top_k?: number = 5,      // number of results
  project?: string,        // project name (default: current)
  kind?: "code" | "docs" | "all" = "all"  // filter by content type
) → {
  results: Array<{
    content: string,       // the relevant text chunk
    score: number,         // relevance score 0-1
    source: {
      file: string,
      start_line: number,
      end_line: number,
      symbol?: string,     // qualified symbol name (code only)
      kind?: string        // function | class | method | ... (code only)
    }
  }>,
  query_time_ms: number
}
```

**Example**:
```
search_knowledge("how does the config system work?")
→ Returns top 5 chunks from config-related files with relevance scores
```

---

#### `ask_knowledge_base`

Full RAG: retrieves context, then generates an answer using the local LLM. Returns both the answer and the source context.

**When to use**: When you want a synthesized answer, not just raw context. Good for explanations, summaries.

```typescript
ask_knowledge_base(
  question: string,        // natural language question
  top_k?: number = 5,      // context chunks to retrieve
  project?: string,        // project name
  stream?: boolean = false // stream the response (HTTP transport only)
) → {
  answer: string,
  sources: Array<{ file: string, line: number, symbol?: string }>,
  context_used: number     // number of context chunks included
}
```

---

### Code Tools

#### `find_symbol`

Exact or fuzzy symbol lookup by name. Much faster and more precise than semantic search for known symbol names.

**When to use**: When you know the function/class name and want its source, signature, or location.

```typescript
find_symbol(
  name: string,                    // symbol name (exact or partial)
  kind?: "function" | "class" | "method" | "interface" | "type" | "any" = "any",
  language?: string,               // filter by language
  project?: string
) → {
  symbols: Array<{
    name: string,
    qualified_name: string,        // ClassName.method_name
    kind: string,
    language: string,
    file: string,
    start_line: number,
    end_line: number,
    signature: string,
    docstring?: string,
    source: string                 // full source code
  }>
}
```

**Example**:
```
find_symbol("parse_config", kind="method")
→ Returns exact match: ConfigLoader.parse_config with full source
```

---

#### `get_file_outline`

Returns the structural outline of a file — all symbols with their line numbers and signatures. Useful for understanding a file's structure before reading it.

```typescript
get_file_outline(
  file_path: string,       // path relative to project root
  project?: string
) → {
  file: string,
  language: string,
  symbols: Array<{
    name: string,
    qualified_name: string,
    kind: string,
    start_line: number,
    end_line: number,
    signature: string
  }>
}
```

**Example**:
```
get_file_outline("nexus/core/config.py")
→ Returns: [NexusConfig (class, 10-45), ConfigLoader (class, 48-120), parse_config (method, 62-84), ...]
```

---

#### `find_references`

Find all code locations that reference a given symbol name. Useful for understanding impact before making changes.

```typescript
find_references(
  symbol: string,          // symbol name to search for
  project?: string
) → {
  references: Array<{
    file: string,
    line: number,
    context: string,       // surrounding 3 lines for context
    in_symbol: string      // which function/method contains this reference
  }>,
  total: number
}
```

---

### Management Tools

#### `get_index_status`

Returns metadata about the current index state.

```typescript
get_index_status(
  project?: string
) → {
  project: string,
  root_path: string,
  index_path: string,
  total_nodes: number,
  code_nodes: number,
  doc_nodes: number,
  languages: Record<string, number>,  // { python: 89, typescript: 41 }
  last_built: string,                 // ISO timestamp
  last_modified: string,              // last file change in source
  is_stale: boolean,                  // source newer than index
  backend: string
}
```

---

#### `list_projects`

List all available project indexes.

```typescript
list_projects() → {
  projects: Array<{
    name: string,
    root_path: string,
    total_nodes: number,
    last_built: string
  }>
}
```

---

#### `trigger_reindex`

Trigger an incremental index update for a project. Only re-embeds changed files.

```typescript
trigger_reindex(
  project?: string,
  force_full?: boolean = false  // rebuild entire index from scratch
) → {
  status: "started" | "already_running",
  job_id: string
}
```

---

## Error Handling

All tools return structured errors following the MCP error format:

```json
{
  "error": {
    "code": "INDEX_NOT_FOUND",
    "message": "No index found for project 'my-project'. Run: nexus index --root /path/to/my-project",
    "recoverable": true
  }
}
```

Error codes:
| Code | Meaning |
|------|---------|
| `INDEX_NOT_FOUND` | Project has not been indexed yet |
| `BACKEND_UNAVAILABLE` | LM Studio/Ollama/mlx not running |
| `PROJECT_NOT_FOUND` | Project name does not exist |
| `REINDEX_IN_PROGRESS` | Index rebuild already running |

---

## Cold Start Behavior

The MCP server loads the index on first tool call (lazy loading). This causes a 1-3 second delay on the first call per session. Subsequent calls are fast.

To pre-warm the index:
```json
{
  "mcpServers": {
    "nexus": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server", "--prewarm"],
      "env": { "NEXUS_PROJECT": "/path/to/project" }
    }
  }
}
```

---

## Multiple Projects via MCP

Run one MCP server per project, each on a different named configuration:

```json
{
  "mcpServers": {
    "nexus-frontend": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": { "NEXUS_PROJECT": "/path/to/frontend" }
    },
    "nexus-backend": {
      "command": "python",
      "args": ["-m", "nexus.mcp.server"],
      "env": { "NEXUS_PROJECT": "/path/to/backend" }
    }
  }
}
```

Or use the `project` parameter in each tool call with a single server instance.
