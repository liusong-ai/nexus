# Getting Started

## Prerequisites

| Requirement | Version | Notes |
|-------------|---------|-------|
| Python | 3.11+ | Required |
| Local LLM backend | — | oMLX, LM Studio, or Ollama |

No cloud API key needed. Nexus runs entirely locally.

---

## Step 1 — Start a local LLM backend

### Recommended: oMLX + LM Studio (Apple Silicon)

This is the simplest setup on Mac: oMLX handles the code LLM, LM Studio handles embeddings.

**oMLX** (code LLM, port 8080)

1. Download [oMLX](https://github.com/ml-explore/mlx-examples) or from the App Store
2. Load `Qwen2.5-Coder-7B-4bit` (≈ 4 GB) — or any mlx-community model
3. Start the server — it runs at `http://localhost:8080`

**LM Studio** (embedding model, port 1234)

1. Download [LM Studio](https://lmstudio.ai)
2. Search and download `nomic-embed-text-v1.5` (274 MB)
3. Local Server → Start (port 1234)

Verify both are up:

```bash
curl -s http://localhost:8080/v1/models | python3 -m json.tool   # oMLX
curl -s http://localhost:1234/v1/models | python3 -m json.tool   # LM Studio
```

---

### Alternative A: LM Studio only (Windows / Linux / Mac)

Use a single LM Studio instance for both embedding and LLM — load both models simultaneously (supported since LM Studio 0.3).

```yaml
backend:
  type: lmstudio
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"
  llm_model: "qwen2.5-coder-7b-instruct"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
```

### Alternative B: Ollama (cross-platform, simplest install)

```bash
brew install ollama          # macOS
ollama serve &
ollama pull nomic-embed-text
ollama pull qwen2.5-coder:7b
```

> **Note:** Ollama's embedding API is single-item only. Large projects will index significantly slower than LM Studio or oMLX.

---

## Step 2 — Install Nexus

```bash
git clone https://github.com/yourname/nexus
cd nexus
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[all]"

# Verify
nexus --version
```

---

## Step 3 — Configure

```bash
cp config/nexus.example.yaml config/nexus.yaml
```

**For oMLX + LM Studio (recommended):**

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

storage:
  type: chroma
  path: "~/.nexus/indexes"
```

All other settings can stay at their defaults. See [backends.md](backends.md) for every option.

---

## Step 4 — Index your project

```bash
nexus index /path/to/your/project
```

Expected output:

```
Indexing /path/to/your/project  (project: default)
╭─ Index complete ──────────────────╮
│  Files scanned   142              │
│  Files indexed   98               │
│  Files skipped   44               │
│  Nodes added     1 847            │
╰───────────────────────────────────╯
```

---

## Step 5 — Connect your agent

```bash
# Generates .claude/mcp.json, .continue/config.json, .cursor/mcp.json
nexus init /path/to/your/project
```

Open the project in Claude Code — Nexus tools appear automatically in the next session.

For Continue, also start the REST API:

```bash
nexus serve   # http://localhost:8000
```

---

## Step 6 — Test a query

```bash
# Single query
nexus query "how does authentication work?"

# Interactive REPL (Ctrl-C to exit)
nexus query
```

---

## Check index status

```bash
nexus status
```

---

## Update the index

Run the same command again — Nexus only re-embeds files that changed:

```bash
nexus index /path/to/your/project
```

To force a full rebuild (required when you change embedding models):

```bash
nexus index /path/to/your/project --rebuild
```

---

## Next steps

- [Backend Configuration](backends.md) — all backend options and model recommendations
- [RAG Engine](rag.md) — tuning retrieval, enabling reranking
- [MCP Server](mcp.md) — all 11 tools with parameters and return formats
- [REST API Reference](api.md) — HTTP endpoints and examples
- [Agent Integration](agents.md) — detailed setup for each agent
