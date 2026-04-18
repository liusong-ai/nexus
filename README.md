# Nexus

**Local AI Infrastructure Platform** — RAG · MCP · Agents · Multi-Backend

Nexus is a fully local, backend-agnostic AI infrastructure layer. It provides semantic retrieval (RAG), a Model Context Protocol (MCP) server, and a REST API, all designed to be consumed by AI agents and coding assistants without sending any data to the cloud.

---

## What Nexus Is

Nexus is **not** a chatbot or an IDE plugin. It is the **foundation layer** that other tools plug into:

```
┌──────────────────────────────────────────────────────────┐
│            AI Agents & Coding Assistants                 │
│  Claude Code  │  Codex  │  CONTINUE  │  Cline  │  Roo   │
└───────────────────────┬──────────────────────────────────┘
                        │  MCP (stdio/HTTP) · REST API
┌───────────────────────▼──────────────────────────────────┐
│                     NEXUS                                │
│  RAG Engine · MCP Server · Code Parser · Hybrid Search  │
└───────────────────────┬──────────────────────────────────┘
                        │  OpenAI-compatible API
┌───────────────────────▼──────────────────────────────────┐
│                Local LLM Backend                         │
│      LM Studio  │  oMLX / mlx-lm  │  Ollama             │
└──────────────────────────────────────────────────────────┘
```

---

## Key Capabilities

| Capability | Description |
|------------|-------------|
| **Hybrid Search** | Vector + BM25 retrieval, cross-encoder reranking |
| **Code-Aware Indexing** | Tree-sitter parsing for 20+ languages, symbol-level precision |
| **MCP Server** | stdio and HTTP transport, rich tool set for agents |
| **REST API** | OpenAI-compatible context endpoints for Continue and custom agents |
| **Multi-Backend** | LM Studio, oMLX/mlx-lm, Ollama — switchable via config |
| **Multi-Project** | Per-project indexes, isolated namespaces |
| **Incremental Indexing** | File watcher + hash tracking, no full rebuilds |
| **Fully Offline** | No cloud calls, no telemetry, data never leaves the machine |

---

## Supported Agents

| Agent | Protocol | Status |
|-------|----------|--------|
| **Claude Code** | MCP (stdio) | Supported |
| **Cline** | MCP (stdio) | Supported |
| **Roo Code** | MCP (stdio) | Supported |
| **CONTINUE** | MCP + HTTP Context Provider | Supported |
| **Codex CLI** | MCP (stdio) | Supported |
| **Custom Agents** | REST API | Supported |

---

## Supported Backends

| Backend | Embedding | LLM | Notes |
|---------|-----------|-----|-------|
| **LM Studio** | ✓ | ✓ | OpenAI-compat at `localhost:1234` |
| **oMLX / mlx-lm** | ✓ | ✓ | OpenAI-compat, Apple Silicon native |
| **Ollama** | ✓ | ✓ | `localhost:11434`, batch size auto |

All backends use the OpenAI-compatible API — switching is a one-line config change.

---

## Quick Start

### 1. Install

```bash
git clone https://github.com/yourname/nexus
cd nexus
pip install -e ".[all]"
```

### 2. Configure backend

```bash
cp config/nexus.example.yaml config/nexus.yaml
# Edit backend.type to: lmstudio | mlx | ollama
```

### 3. Index a project

```bash
nexus index --root /path/to/your/project
```

### 4. Connect an agent

```bash
# For Claude Code / Cline / Roo — add MCP server:
nexus init --root /path/to/your/project

# For CONTINUE — start the API server:
nexus serve --root /path/to/your/project
```

### 5. Query directly (optional)

```bash
nexus query "how does authentication work?"
```

---

## Project Structure

```
nexus/
├── nexus/
│   ├── core/              # Config, backend abstraction, storage
│   ├── rag/               # Indexer, hybrid retriever, reranker, watcher
│   ├── mcp/               # MCP server and tool definitions
│   ├── api/               # REST API (FastAPI)
│   └── agents/            # Agent config generators
├── scripts/               # CLI entry points
├── config/                # Configuration templates
└── docs/                  # Documentation
```

---

## Documentation

- [Getting Started](docs/getting-started.md)
- [Backend Configuration](docs/backends.md)
- [RAG Engine](docs/rag.md)
- [MCP Server](docs/mcp.md)
- [Agent Integration](docs/agents.md)
- [REST API Reference](docs/api.md)
- [Architecture](ARCHITECTURE.md)

---

## Design Philosophy

1. **Agent-first** — MCP is the primary interface, not an afterthought
2. **Backend-agnostic** — local model backends are interchangeable
3. **Code-aware by default** — AST-level understanding, not text chunking
4. **Hybrid retrieval** — keyword + semantic + reranking, not just cosine similarity
5. **Always offline** — no external network calls required

---

## Version

`v0.1.0` — Initial architecture release

See [CHANGELOG](CHANGELOG.md) for history.
