# Changelog

All notable changes to Nexus are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

### Planned
- ChromaDB storage backend
- Cross-encoder reranking (BAAI/bge-reranker)
- File watcher for incremental indexing
- Streaming responses in MCP and REST API
- Codex CLI integration config generator

---

## [0.1.0] — 2026-04-17

### Added
- Initial architecture and documentation
- Project scaffolding: directory structure, pyproject.toml, config schema
- Multi-backend design: LM Studio, oMLX/mlx-lm, Ollama
- Hybrid retrieval design: vector + BM25 + RRF fusion
- Tree-sitter code parser design (20+ languages)
- MCP server specification with 8 tools across 3 categories
- REST API specification (OpenAI-compatible + Continue context provider)
- Agent integration documentation: Claude Code, Codex, CONTINUE, Cline, Roo
- Multi-project namespace design
- CLAUDE.md for Claude Code integration

### Migrated from LocalRAG v0.3
- Code-aware symbol extraction concepts
- MCP tool structure (search_knowledge, ask_knowledge_base, get_index_status)
- Agent config templates (Cline, Roo, Continue)
- File filter and skip rules logic
- Entry point detection logic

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
