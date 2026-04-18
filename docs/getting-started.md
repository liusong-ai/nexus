# Getting Started

## Prerequisites

| Requirement | Version | Notes |
|-------------|---------|-------|
| Python | 3.11+ | Required |
| One local backend | — | LM Studio, oMLX, or Ollama |
| Git | any | For installation |

You do **not** need a cloud API key. Nexus runs entirely locally.

---

## Installation

### 1. Clone and install

```bash
git clone https://github.com/yourname/nexus
cd nexus
pip install -e ".[all]"
```

Optional extras:
```bash
pip install -e ".[chroma]"   # ChromaDB vector store (recommended)
pip install -e ".[dev]"      # Development tools (pytest, mypy, ruff)
```

### 2. Verify installation

```bash
nexus --version
# Nexus 0.1.0
```

---

## Choose and Start a Backend

Nexus needs a local LLM backend for embeddings and (optionally) generation.

### Option A: LM Studio (recommended for most users)

1. Download [LM Studio](https://lmstudio.ai)
2. Download an embedding model: search for `nomic-embed-text` in LM Studio
3. Download a code LLM: search for `qwen2.5-coder` (7B or 14B)
4. Start the Local Server in LM Studio (default: `http://localhost:1234`)
5. Load both models in the server

### Option B: oMLX / mlx-lm (Apple Silicon, fastest)

```bash
pip install mlx-lm
mlx_lm.server --model mlx-community/Qwen2.5-Coder-7B-Instruct-4bit --port 8080
```

For embeddings with mlx-lm, run a second server on a different port or use LM Studio for embeddings.

### Option C: Ollama

```bash
ollama pull nomic-embed-text
ollama pull qwen2.5-coder:7b
# Ollama runs automatically at http://localhost:11434
```

---

## Configure Nexus

```bash
cp config/nexus.example.yaml config/nexus.yaml
```

Edit `config/nexus.yaml`:

```yaml
backend:
  type: lmstudio          # lmstudio | mlx | ollama
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"   # LM Studio requires any non-empty string
  llm_model: "qwen2.5-coder-7b-instruct"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768

storage:
  type: chroma             # chroma | simple
  path: "~/.nexus/indexes"

query:
  top_k: 5
  use_reranker: false      # enable after first setup
```

See [Backend Configuration](backends.md) for all options.

---

## Index Your First Project

Place your project's knowledge (code, docs, configs) in a directory and run:

```bash
nexus index --root /path/to/your/project
```

Nexus will:
1. Scan all files, classify them as code or documentation
2. Parse code files with tree-sitter (symbol-level precision)
3. Split documentation into sentence chunks
4. Embed all nodes in batches
5. Store vectors and BM25 index to disk
6. Save a hash manifest for incremental updates

Output:
```
Nexus v0.1.0 — Indexing /path/to/your/project
  Backend: LM Studio @ http://localhost:1234/v1
  Storage: ChromaDB @ ~/.nexus/indexes/your-project

  Scanning files...
    Code files:  142 files → 1,847 symbols
    Doc files:   38 files  → 412 chunks
    Skipped:     23 files  (test files, node_modules, ...)

  Embedding 2,259 nodes (batch=32)...
    [████████████████████] 100% 2259/2259 nodes

  Done in 47s
  Index: ~/.nexus/indexes/your-project/
```

---

## Connect Your Agent

### Claude Code

```bash
nexus init --root /path/to/your/project
```

This generates `.claude/mcp_settings.json` in your project. Open the project in Claude Code — Nexus tools will appear automatically.

### Cline / Roo Code

Same command:
```bash
nexus init --root /path/to/your/project
```

Generates `.cline/mcp_settings.json` and `.roo/mcp_settings.json`.

### CONTINUE

Start the REST API:
```bash
nexus serve --root /path/to/your/project
```

Add to your `~/.continue/config.json`:
```json
{
  "contextProviders": [
    {
      "name": "http",
      "params": {
        "url": "http://localhost:8000/context",
        "title": "Nexus",
        "description": "Local knowledge base",
        "displayTitle": "Nexus KB"
      }
    }
  ]
}
```

Use `@Nexus` in Continue chat to query your knowledge base.

---

## Test It

Query directly from the terminal:

```bash
nexus query "how does authentication work?"
```

Or in interactive REPL mode:

```bash
nexus query
> how does authentication work?
[answer from your codebase...]
> exit
```

---

## Check Index Status

```bash
nexus status

Project: your-project
Path:    /path/to/your/project
Index:   ~/.nexus/indexes/your-project/

  Nodes:       2,259 (code: 1,847 | docs: 412)
  Languages:   Python (89), TypeScript (41), Go (12)
  Last built:  2026-04-17 14:32:01
  Last change: 2026-04-17 14:32:01
  Status:      up-to-date
```

---

## Update the Index

When your project changes, update incrementally:

```bash
nexus index --root /path/to/your/project
# Only re-embeds changed files — much faster than a full rebuild
```

Or enable the file watcher for automatic updates:

```bash
nexus watch --root /path/to/your/project
# Runs in foreground, updates index when files change
```

---

## Next Steps

- [Backend Configuration](backends.md) — switch backends, tune models
- [RAG Engine](rag.md) — tune retrieval, enable reranking
- [Agent Integration](agents.md) — detailed setup for each agent
- [MCP Server](mcp.md) — available tools and usage
- [REST API Reference](api.md) — HTTP endpoints and formats
