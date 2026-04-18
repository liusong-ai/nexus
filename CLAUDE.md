# Nexus — Claude Code Integration Guide

This file is read automatically by Claude Code when working in this repository.

## Project Overview

Nexus is a local AI infrastructure platform providing RAG, MCP, and REST API services for AI agents. It is written in Python 3.11+ and uses LlamaIndex as the RAG framework.

## Repository Structure

```
nexus/
├── nexus/
│   ├── core/
│   │   ├── config.py          # NexusConfig dataclass and YAML loader
│   │   ├── backends/          # LLM + embedding backend abstraction
│   │   └── storage/           # Vector store abstraction
│   ├── rag/
│   │   ├── indexer.py         # Index orchestration
│   │   ├── retriever.py       # HybridRetriever (vector + BM25)
│   │   ├── reranker.py        # Optional cross-encoder reranking
│   │   ├── watcher.py         # FileWatcher for incremental indexing
│   │   └── code/              # Tree-sitter code parsing pipeline
│   ├── mcp/
│   │   ├── server.py          # FastMCP server entry point
│   │   └── tools/             # MCP tool implementations
│   ├── api/
│   │   └── server.py          # FastAPI REST server
│   └── agents/                # Agent config file generators
├── scripts/                   # CLI entry points (nexus index/query/serve/init)
├── config/                    # nexus.yaml and agent config templates
└── docs/                      # Documentation
```

## Key Conventions

### Configuration
All configuration flows through `NexusConfig` loaded from `config/nexus.yaml`. Never hardcode paths, model names, or URLs. Pass config explicitly through constructors.

### Backend Abstraction
All LLM and embedding calls go through `BackendBase`. Never import a specific backend (`LMStudioBackend`, `OllamaBackend`) outside of `nexus/core/backends/`. Use dependency injection via config.

### Async First
All backend calls (`embed`, `complete`, `stream_complete`) are `async`. MCP tools and API endpoints are also async. Use `asyncio.gather()` for parallel operations.

### No Side Effects at Import
Module-level code must not start servers, open files, or make network calls. Everything is initialized lazily inside class constructors or explicit `async def setup()` methods.

## Development Commands

```bash
# Install in dev mode
pip install -e ".[dev]"

# Run MCP server (default project)
python -m nexus.mcp.server

# Run REST API server
python -m nexus.api.server

# Build index for a project
nexus index --root /path/to/project

# Run tests
pytest tests/ -v

# Type check
mypy nexus/
```

## Adding a New Backend

1. Create `nexus/core/backends/yourbackend.py`
2. Subclass `BackendBase` and implement all abstract methods
3. Register it in `nexus/core/backends/__init__.py` backend registry
4. Add config schema entry in `NexusConfig`
5. Add documentation in `docs/backends.md`

## Adding a New MCP Tool

1. Create or edit a file in `nexus/mcp/tools/`
2. Decorate with `@mcp.tool()` (FastMCP)
3. Tool functions must be async
4. Return structured data (dict or Pydantic model), not raw strings
5. Document the tool in `docs/mcp.md`

## Adding a New Language to Code Parser

1. Install the tree-sitter grammar: `pip install tree-sitter-yourlang`
2. Add language entry in `nexus/rag/code/parser.py` language registry
3. Implement symbol extraction rules in `nexus/rag/code/symbols.py`
4. Add test fixtures in `tests/code/fixtures/`
5. Update supported languages list in `docs/rag.md` and `ARCHITECTURE.md`

## Testing

- Unit tests: `tests/unit/` — pure Python, no external services
- Integration tests: `tests/integration/` — require a running backend (tag with `@pytest.mark.integration`)
- Fixtures for code parsing: `tests/code/fixtures/` — one file per language

Run only unit tests (no backend needed):
```bash
pytest tests/unit/ -v
```

## Important Notes

- The project uses `pyproject.toml` (not `setup.py`) with `[project.scripts]` for CLI entry points
- All file paths in config are resolved relative to a configurable `base_dir`, never hardcoded
- MCP server must support both stdio (for local agents) and HTTP (for remote agents)
- Streaming is expected for all LLM completion calls — don't buffer the full response
