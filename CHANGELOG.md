# Changelog

All notable changes to Nexus are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

### Planned
- Integration tests (requires running backend)
- `nexus/rag/pipeline.py` — full RAG query pipeline with LLM generation
- ChromaDB integration tests
- mypy strict pass on all modules

---

## [0.2.0] — 2026-04-17

### Added

#### Backend Layer (`nexus/core/backends/`)
- `BackendBase` — abstract interface: `embed`, `complete`, `stream_complete`, `health_check`, `embed_in_batches`
- `LMStudioBackend` — OpenAI-compatible client for LM Studio (`localhost:1234`)
- `MLXBackend` — mlx-lm server client; supports local `sentence-transformers` for embedding
- `OllamaBackend` — Ollama native API (`/api/generate`, `/api/embeddings`), single-item embed
- `OpenAICompatBackend` — generic OpenAI-compatible backend
- `_openai_mixin.py` — shared async httpx client with retry logic, reused by LMStudio/MLX/OpenAICompat
- `create_backend(config)` factory with backend registry

#### Configuration (`nexus/core/config.py`)
- `NexusConfig` dataclass tree — `BackendConfig`, `StorageConfig`, `IndexConfig`, `QueryConfig`, `MCPConfig`, `APIConfig`, `LoggingConfig`
- `from_yaml()` loader with cascading defaults
- `default()` searches `config/nexus.yaml`, `nexus.yaml`, `~/.nexus/nexus.yaml`
- `storage_path(project)` — resolves per-project storage paths

#### Storage Layer (`nexus/core/storage/`)
- `VectorStoreBase` — abstract interface: `add`, `query`, `delete`, `count`
- `TextNode` and `NodeWithScore` data classes
- `SimpleStore` — JSON file-backed store, pure-Python cosine similarity, zero dependencies
- `ChromaStore` — ChromaDB persistent store with cosine HNSW index
- `create_store(config)` factory

#### RAG Engine (`nexus/rag/`)
- `TreeSitterParser` — AST-based code parser for 13 languages via tree-sitter grammars
  - Dedicated extractors for Python, TypeScript/TSX/JSX, JavaScript, Go, Rust
  - Generic extractor for Java, C, C++, C#, Ruby, Bash
- `CodeSymbol` dataclass — name, qualified\_name, kind, language, file\_path, line range, source, signature, docstring, decorators, is\_entry\_point
- `SymbolKind` enum — function, method, class, interface, struct, constant, type\_alias, module
- `NodeBuilder` — `symbol_to_node`, `file_summary_node`, `build_nodes`; adds context header per node
- `BM25Index` — rank-bm25 backed sparse index; incremental add/delete; pkl persistence; file→node\_id map
- `Indexer` — full pipeline: file discovery, hash manifest, incremental skip, batch embed, vector+BM25 write
- `HybridRetriever` — parallel dense+sparse retrieval, RRF fusion
- `Reranker` — optional cross-encoder reranking (FlagEmbedding or CrossEncoder); graceful fallback
- `FileWatcher` — watchdog-based directory monitor with 500 ms debounce, thread-safe async dispatch

#### Interface Layer
- `NexusRuntime` — singleton holding backend + per-project contexts; lazy init
- **MCP server** (`nexus/mcp/`) — FastMCP with 9 tools:
  - Search: `search`, `search_code`
  - Symbols: `lookup_symbol`, `get_file_outline`, `find_references`
  - Context: `get_context`, `get_related_context`
  - Management: `index_status`, `list_projects`, `trigger_reindex`, `health_check`
  - Supports stdio and HTTP (streamable-http) transports
- **REST API** (`nexus/api/`) — FastAPI with 7 endpoints:
  - `GET /v1/health`, `GET /v1/projects`, `GET /v1/status/{project}`
  - `POST /v1/search`, `POST /v1/context`, `POST /v1/index`
  - `POST /v1/chat/completions` — OpenAI-compatible, streaming SSE
  - Optional Bearer token auth
- **CLI** (`nexus/cli.py`) — Click commands: `index`, `query` (interactive REPL), `serve`, `mcp`, `status`, `init`; Rich output
- **Agent config generator** (`nexus/agents/`) — writes `.claude/mcp.json`, `.continue/config.json`, `.cursor/mcp.json`

#### Tests
- 46 unit tests, 0 failures
- Coverage: config, simple store, backends, BM25, RRF fusion, tree-sitter parser, node builder, indexer (incremental), API endpoints, agent generator, runtime singleton

### Fixed
- `pyproject.toml` build backend corrected from `setuptools.backends.legacy` to `setuptools.build_meta` (Python 3.14 compatibility)
- BM25 `query()` no longer drops zero-score results (IDF=0 is expected with small corpora)

---

## [0.1.0] — 2026-04-17

### Added
- Initial architecture and documentation
- Project scaffolding: directory structure, `pyproject.toml`, config schema
- Multi-backend design: LM Studio, oMLX/mlx-lm, Ollama
- Hybrid retrieval design: vector + BM25 + RRF fusion
- Tree-sitter code parser design (20+ languages)
- MCP server specification
- REST API specification
- Agent integration documentation: Claude Code, Continue, Cline, Roo
- Multi-project namespace design
- `CLAUDE.md` for Claude Code integration

### Migrated from LocalRAG v0.3
- Code-aware symbol extraction concepts
- MCP tool structure
- Agent config templates
- File filter and skip rules logic

---

## LocalRAG History (predecessor)

### [0.3.0] — 2026-04
- Added MCP server (FastMCP, stdio transport)
- Added multi-project index support
- Added init_project.py for one-command setup

### [0.2.0] — 2026-03
- Added code-aware indexing (AST for Python, regex for TS/JS/C#)
- Added symbol extraction with metadata
- Added REST API server (FastAPI)
- Added Continue HTTP context provider integration

### [0.1.0] — 2026-02
- Initial local RAG implementation
- Ollama embedding + LLM integration
- SimpleVectorStore with JSON persistence
- Basic CLI for build and query
