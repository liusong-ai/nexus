<div align="right">
  <strong>English</strong> | <a href="README.zh-CN.md">中文</a>
</div>

# Nexus

**Local AI Infrastructure Platform** — RAG · MCP · Agent Integration · Multi-Backend

Nexus is a fully local, backend-agnostic AI infrastructure layer. It provides semantic retrieval (RAG), a Model Context Protocol (MCP) server, and a REST API — designed for AI coding assistants, with all data staying on your machine.

---

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│            AI Agents & Coding Assistants                 │
│  Claude Code  │  Continue  │  Cursor  │  Cline  │  Roo  │
└───────────────────────┬──────────────────────────────────┘
                        │  MCP (stdio/HTTP) · REST API
┌───────────────────────▼──────────────────────────────────┐
│                     NEXUS                                │
│  RAG Engine · MCP Server · Code Parser · Hybrid Search  │
└───────────────────────┬──────────────────────────────────┘
                        │  OpenAI-compatible API
┌───────────────────────▼──────────────────────────────────┐
│                Local LLM Backend                         │
│      LM Studio  │  mlx-lm (Apple Silicon)  │  Ollama     │
└──────────────────────────────────────────────────────────┘
```

---

## Key Features

| Feature | Description |
|---------|-------------|
| **Hybrid Search** | Vector + BM25 dual-path retrieval, RRF fusion, optional cross-encoder reranking |
| **Code-Aware Indexing** | tree-sitter AST parsing, symbol-level precision, 13 languages |
| **MCP Server** | stdio and HTTP transports, 20+ tools covering search, symbols, context, git, terminal, web, SQL |
| **REST API** | OpenAI-compatible completion + streaming SSE, agent/plan/cancel/approve endpoints, skills, memory |
| **Web UI** | Chat-first browser UI — conversation, projects, skills, memory, backend config |
| **Agent & Plan Modes** | Autonomous tool-calling loop and multi-step plan execution with streaming activity strip |
| **Model Capability Detection** | Auto-detects whether a model supports function calling; falls back to text-mode ReAct for models without native tool use |
| **Tool Approval Gate** | Sensitive tools (`run_command`, `write_file`, `str_replace`) can require explicit Allow / Deny before execution |
| **Task Cancellation** | Stop button propagates server-side via `/v1/nexus/cancel`; cancels tool execution mid-stream |
| **File Changeset + Rollback** | Session changeset panel accumulates all file edits; Accept all / Revert all restores to task-start git SHA |
| **Skills System** | File-based skill library (engineering, architect, product, QA) with custom skill support |
| **Persistent Memory** | Semantic memory recall injected into every conversation |
| **Terminal Chat** | Rich-based interactive REPL (`nexus` by default) with chat/agent/plan modes |
| **VS Code Extension** | In-editor sidebar: Chat / Agent / Plan, activity strip, changeset panel, approval card, session history, Markdown + syntax rendering, right-click code actions, diagnostics quick-fix |
| **Multi-Backend** | LM Studio · mlx-lm · Ollama — switch with one config line |
| **Multi-Project** | Per-project isolated index namespaces with shared routing helper |
| **Incremental Indexing** | SHA-256 hash manifest, only re-embeds changed files |
| **Fully Offline** | No cloud calls, no telemetry, data never leaves the machine |

---

## Supported Agents

| Agent | Protocol | Status |
|-------|----------|--------|
| **Claude Code** | MCP stdio | ✅ Supported |
| **Cursor** | MCP stdio | ✅ Supported |
| **Cline** | MCP stdio | ✅ Supported |
| **Roo Code** | MCP stdio | ✅ Supported |
| **Continue** | MCP + HTTP Context Provider | ✅ Supported |
| **Custom Agents** | REST API | ✅ Supported |

---

## Supported Backends

| Backend | Embedding | LLM | Best For |
|---------|-----------|-----|----------|
| **LM Studio** | ✅ | ✅ | General use, GUI model management, Windows/Mac/Linux |
| **mlx-lm** | ✅ (via LM Studio) | ✅ | Apple Silicon — fastest local inference on Mac |
| **Ollama** | ✅ | ✅ | Simplest setup, cross-platform |

---

## Quick Start

### Step 1 — Start a local LLM runtime

#### Recommended: oMLX + LM Studio (Apple Silicon)

**oMLX** (code LLM, port 8080)

1. Download oMLX from the App Store or [GitHub](https://github.com/ml-explore/mlx-examples)
2. Load `Qwen2.5-Coder-7B-4bit` (≈ 4 GB) — or any mlx-community model
3. Start the server — it runs at `http://localhost:8080`

**LM Studio** (embedding model, port 1234)

1. Download [LM Studio](https://lmstudio.ai)
2. Search and download `nomic-embed-text-v1.5` (274 MB)
3. Local Server → Start (port 1234)

#### Alternative A — LM Studio only (Windows / Linux / Mac)

Use a single LM Studio instance for both embedding and LLM — load both models simultaneously (supported since LM Studio 0.3).

#### Alternative B — Ollama (simplest install)

```bash
brew install ollama          # macOS; see https://ollama.com for other platforms
ollama serve &
ollama pull nomic-embed-text
ollama pull qwen2.5-coder:7b
```

### Step 2 — Install Nexus

```bash
git clone https://github.com/yourname/nexus
cd nexus
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[all]"
```

### Step 3 — Configure

```bash
cp config/nexus.example.yaml config/nexus.yaml
# Edit backend.type: lmstudio | mlx | ollama
```

See [full config examples](#configuration-examples) below.

### Step 4 — Index a project

```bash
nexus index /path/to/your/project
```

### Step 5 — Connect an agent

```bash
# Claude Code / Cursor / Cline / Roo — generate MCP config files
nexus init /path/to/your/project

# Continue — start the REST API
nexus serve

# Nexus terminal chat — also auto-starts REST API + MCP companion services
nexus
```

### Step 6 — Test a query

```bash
nexus query "how does authentication work?"

# or interactive REPL
nexus query
```

---

## Configuration Examples

### LM Studio

```yaml
backend:
  type: lmstudio
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"
  llm_model: "qwen2.5-coder-7b-instruct"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
  request_timeout: 120
  max_retries: 3
```

### oMLX + LM Studio Embedding (Apple Silicon recommended)

```yaml
backend:
  type: mlx
  base_url: "http://localhost:8080/v1"        # oMLX
  api_key: "mlx"
  llm_model: "mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"
  embed_base_url: "http://localhost:1234/v1"  # LM Studio
  embed_api_key: "lm-studio"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
```

### Ollama

```yaml
backend:
  type: ollama
  base_url: "http://localhost:11434"
  api_key: ""
  llm_model: "qwen2.5-coder:7b"
  embed_model: "nomic-embed-text"
  embed_dim: 768
  embed_batch_size: 1    # Ollama does not support batching — must be 1
```

### Storage & Retrieval

```yaml
storage:
  type: chroma           # chroma (recommended) | simple (no deps, small projects)
  path: "~/.nexus/indexes"

index:
  skip_dirs: [node_modules, .git, .venv, __pycache__, dist, build]
  min_symbol_lines: 3
  max_symbol_tokens: 1024
  include_file_summary: true

query:
  top_k: 5
  dense_top_k: 20
  sparse_top_k: 20
  use_reranker: false    # enable for higher precision; requires nexus[reranker]

mcp:
  transport: stdio       # stdio | http
  http_port: 3000

api:
  host: "127.0.0.1"
  port: 8000
```

---

## CLI Commands

```bash
nexus index   <root>            # Build/update index (incremental by default)
nexus index   <root> --rebuild  # Force full rebuild

nexus query   [text]            # Single query or interactive REPL
nexus query   -k 10             # Return 10 results

nexus serve                     # Start REST API + Web UI (http://localhost:8000)
nexus ui                        # Launch Web UI directly (http://localhost:7860/ui)
nexus mcp                       # Start MCP server (stdio)
nexus mcp     --transport http --port 3000

nexus                           # Default terminal chat entry
nexus --mode agent              # Start directly in Agent mode
nexus --mode plan               # Start directly in Plan mode
nexus chat                      # Interactive terminal chat (chat mode)
nexus chat    --mode agent      # Agent mode — autonomous tool loop
nexus chat    --mode plan       # Plan mode — generate plan then execute
nexus chat    --project myproj  # Set active project

nexus launch   claude           # Launch Claude against the local Nexus proxy
nexus launch   codex            # Launch Codex against the local Nexus proxy

nexus status                    # Show index statistics
nexus init    <root>            # Generate agent configs (.claude/ .continue/ .cursor/)

nexus skills list               # List built-in and user skills
nexus skills run engineering/code-review --args "review this module"
nexus skills sync <root>        # Export skills as Claude slash commands
```

Notes:
- `nexus` and `nexus ui` now auto-start companion REST API / MCP services when needed.
- If the preferred API or MCP port is occupied, Nexus automatically falls back to the next available port.
- `nexus chat` remains available as an explicit alias, but `nexus` is the recommended entry point.

## VS Code Extension

Nexus now includes a local VS Code extension scaffold in [vscode-extension](</Users/aistation/AI/workspace/nexus/vscode-extension>) for in-editor chat and agent workflows.

- Sidebar chat inside VS Code with `Chat`, `Agent`, and `Plan` modes
- Active editor context, selection, and diagnostics injection
- Streaming task timeline aligned with Nexus Web UI plan / agent flows
- Patch preview, side-by-side diff opening, and apply-back actions
- Per-answer worktree snapshot card for changed files
- Explicit workspace project binding for Agent / Plan, avoiding accidental fallback into a stale `default` index

Development run:

```bash
cd vscode-extension
npm install
```

Then open `vscode-extension/` in VS Code and start the `Run Nexus Extension` launch configuration.

See [vscode-extension/README.md](</Users/aistation/AI/workspace/nexus/vscode-extension/README.md>) for installation and packaging details.

Indexing and project-routing notes:

- Nexus now treats the active workspace folder name as the canonical project namespace unless you explicitly override it.
- `Agent` and `Plan` requests send both the current `project` and `workspace_root`, so repository tools and semantic search stay bound to the same workspace.
- Empty fallback namespaces are no longer injected into project lists, and invalid index roots are rejected instead of creating empty `0 files / 0 nodes` shells.

---

## MCP Tools

| Category | Tool | Description |
|----------|------|-------------|
| Search | `search` | Hybrid vector + BM25 retrieval |
| Search | `search_code` | Code search with language/kind filters |
| Symbols | `lookup_symbol` | Find symbol by exact or partial name |
| Symbols | `get_file_outline` | All symbols in a file with line numbers |
| Symbols | `find_references` | Find usages of a symbol |
| Context | `get_context` | Formatted context block for prompt injection |
| Context | `get_related_context` | Context related to a given file |
| Management | `index_status` | Index statistics |
| Management | `trigger_reindex` | Trigger index build |
| Management | `health_check` | Backend reachability check |
| Management | `list_projects` | List all project namespaces |
| Git | `git_status` | Working tree status |
| Git | `git_log` | Commit history |
| Git | `git_diff` | File or staged diff |
| Git | `git_blame` | Line-by-line authorship |
| Git | `git_branches` | List branches |
| Git | `git_show` | Show a specific commit |
| Terminal | `run_command` | Run shell command (safe-mode whitelist) |
| Terminal | `list_directory` | List files in a directory |
| Web | `web_search` | DuckDuckGo search (no API key required) |
| Web | `fetch_url` | Fetch and extract text from a URL |
| Web | `search_docs` | Site-restricted documentation search |
| SQL | `sql_query` | Execute SQL (SQLite / PostgreSQL / MySQL) |
| SQL | `sql_schema` | Inspect database schema |

---

## REST API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/v1/health` | Backend health check |
| GET | `/v1/models` | List available models (proxied from backend) |
| GET | `/v1/projects` | List all projects |
| DELETE | `/v1/projects/{name}` | Delete a project |
| GET | `/v1/status/{project}` | Index statistics with last-updated timestamp |
| POST | `/v1/search` | Hybrid search |
| POST | `/v1/context` | Formatted context (for prompt injection) |
| POST | `/v1/index` | Trigger index build |
| POST | `/v1/chat/completions` | OpenAI-compatible completion (streaming SSE) |
| POST | `/v1/nexus/chat` | RAG + memory augmented chat (streaming SSE) |
| POST | `/v1/nexus/agent` | Agent mode — autonomous tool loop (streaming SSE) |
| POST | `/v1/nexus/plan` | Plan mode — generate plan + execute (streaming SSE) |
| GET | `/v1/skills` | List all skills |
| POST | `/v1/skills/{category}/{name}/run` | Run a skill |
| GET | `/v1/memory` | List / search memories |
| POST | `/v1/memory` | Add a memory |
| DELETE | `/v1/memory/{id}` | Delete a memory |

Swagger UI: `http://localhost:8000/docs`

---

## Supported Languages

tree-sitter AST parsing extracts functions, methods, classes, structs, and more:

`Python` · `TypeScript` · `TSX` · `JavaScript` · `JSX` · `Go` · `Rust` · `Java` · `C` · `C++` · `C#` · `Ruby` · `Bash`

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `Backend healthy: False` | Ensure LM Studio / mlx-lm / Ollama is running |
| `embed_dim` mismatch | Match `embed_dim` to the model's actual output dimension (nomic=768, bge-m3=1024) |
| `nodes_added: 0` after indexing | Check `min_symbol_lines` (default 3), or verify file extension is in `include_extensions` |
| MCP tools missing in Claude Code | Verify `.claude/mcp.json` path is correct; `python` must point to the venv |
| ChromaDB import error | `pip install 'nexus-ai[chroma]'` or set `storage.type: simple` |
| Ollama indexing very slow | `embed_batch_size` must be `1` (Ollama API limitation) |

---

## Project Structure

```
nexus/
├── nexus/
│   ├── core/
│   │   ├── config.py          # NexusConfig dataclass tree and YAML loader
│   │   ├── backends/          # LLM + embedding backend abstraction
│   │   └── storage/           # Vector store abstraction (Chroma / Simple)
│   ├── rag/
│   │   ├── indexer.py         # Index orchestration (discovery, hash manifest, batch embed)
│   │   ├── retriever.py       # HybridRetriever (vector + BM25 + RRF)
│   │   ├── bm25.py            # BM25Index (rank-bm25, pkl persistence)
│   │   ├── reranker.py        # Optional cross-encoder reranking
│   │   ├── watcher.py         # FileWatcher (watchdog + debounce)
│   │   └── code/              # tree-sitter code parsing pipeline
│   ├── mcp/
│   │   ├── server.py          # FastMCP server entry point
│   │   └── tools/             # search / symbols / context / git / terminal / web / sql
│   ├── api/
│   │   ├── server.py          # FastAPI REST server
│   │   ├── agent.py           # Agent & Plan streaming loops with 12 built-in tools
│   │   └── anthropic_proxy.py # Anthropic Messages API proxy
│   ├── ui/
│   │   └── web.py             # Browser management UI (chat, projects, memory, skills)
│   ├── skills/
│   │   ├── registry.py        # File-based skill registry
│   │   ├── runner.py          # Skill execution engine
│   │   └── builtin/           # Built-in skill library (engineering/architect/product/qa)
│   ├── memory/
│   │   └── manager.py         # Persistent memory store with semantic recall
│   ├── terminal/
│   │   └── chat.py            # Rich-based interactive terminal chat
│   ├── agents/
│   │   └── generator.py       # .claude/ .continue/ .cursor/ config generator
│   ├── runtime.py             # NexusRuntime singleton
│   └── cli.py                 # Click CLI entry point
├── tests/unit/                # Unit tests, no external services required
├── config/
│   └── nexus.example.yaml
└── docs/
    ├── getting-started.md
    ├── backends.md
    ├── rag.md
    ├── mcp.md
    ├── api.md
    ├── agents.md
    ├── acceptance-matrix.md
    ├── acceptance-matrix.zh-CN.md
    ├── product-plan.md
    └── product-plan.zh-CN.md
```

---

## Development

```bash
# Install dev dependencies
pip install -e ".[dev]"

# Run unit tests (no backend needed)
pytest tests/unit/ -v

# Type check
mypy nexus/

# Lint
ruff check nexus/ tests/
```

---

## Documentation

- [Getting Started](docs/getting-started.md)
- [Backend Configuration](docs/backends.md)
- [RAG Engine](docs/rag.md)
- [MCP Server](docs/mcp.md)
- [REST API Reference](docs/api.md)
- [Agent Integration](docs/agents.md)
- [Acceptance Matrix](docs/acceptance-matrix.md)
- [Acceptance Matrix (Chinese)](docs/acceptance-matrix.zh-CN.md)
- [Productization Plan](docs/product-plan.md)
- [Productization Plan (Chinese)](docs/product-plan.zh-CN.md)
- [Architecture](ARCHITECTURE.md)

---

## Version

**v0.5.0** — VS Code extension sessions · Workspace-aware project binding · Safer index / project routing

See [CHANGELOG](CHANGELOG.md) for history.

---

## License

Nexus is released under the [MIT License](LICENSE).

---

<div align="center">
  <strong>English</strong> | <a href="README.zh-CN.md">中文</a>
</div>
