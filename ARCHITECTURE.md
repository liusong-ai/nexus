# Nexus — Architecture

## Overview

Nexus is structured as a layered platform. Each layer has a single responsibility and a clean interface to the layers above and below. No layer depends on implementation details of another.

```
┌──────────────────────────────────────────────────────────────┐
│                     INTERFACE LAYER                          │
│                                                              │
│   MCP Server (stdio/HTTP)    REST API (FastAPI)    CLI           │
│   nexus/mcp/server.py        nexus/api/server.py   nexus/cli.py  │
└──────────────────┬───────────────────┬──────────────────────┘
                   │                   │
┌──────────────────▼───────────────────▼──────────────────────┐
│                     RAG ENGINE                               │
│                                                              │
│   Indexer          HybridRetriever      Reranker            │
│   rag/indexer.py   rag/retriever.py     rag/reranker.py     │
│                                                              │
│   FileWatcher      Chat / Agent Layer                       │
│   rag/watcher.py   api/server.py + api/agent.py            │
└──────────────────┬──────────────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────────────┐
│                   CODE PARSER                                │
│                                                              │
│   TreeSitterParser    SymbolExtractor    NodeBuilder        │
│   rag/code/parser.py  rag/code/symbols.py rag/code/nodes.py │
│                                                              │
│   Supported: Python · TypeScript · JavaScript · Go · Rust   │
│              Java · C · C++ · C# · Ruby · PHP · Swift + more│
└──────────────────┬──────────────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────────────┐
│                   BACKEND LAYER                              │
│                                                              │
│   BackendBase           LMStudioBackend    MLXBackend       │
│   core/backends/base.py   lmstudio.py       mlx.py          │
│                           OllamaBackend                     │
│                           ollama.py                         │
│                                                              │
│   EmbeddingService      LLMService                          │
│   (via backend)         (via backend)                       │
└──────────────────┬──────────────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────────────┐
│                   STORAGE LAYER                              │
│                                                              │
│   VectorStoreBase       ChromaStore      SimpleStore        │
│   core/storage/base.py  chroma.py        simple.py          │
│                                                              │
│   BM25Index             DocStore                            │
│   (rank-bm25)           (JSON/SQLite)                       │
└──────────────────────────────────────────────────────────────┘
```

---

## Component Descriptions

### Interface Layer

#### MCP Server (`nexus/mcp/`)
The primary integration point for AI agents. Implements the Model Context Protocol over stdio (for local agent integration) and HTTP (for remote/browser agents).

Exposes the following tool categories:
- **Search tools** — semantic and keyword search across the knowledge base
- **Symbol tools** — precise code symbol lookup, reference finding, outline
- **Context tools** — retrieve context windows optimized for agent prompts
- **Management tools** — index status, project switching, reindex triggers

#### REST API (`nexus/api/`)
FastAPI-based HTTP server. Provides:
- OpenAI-compatible `/v1/` endpoints for tools that speak OpenAI format
- Continue-compatible context provider endpoint
- Standard CRUD endpoints for index management
- Streaming support via Server-Sent Events (SSE)

#### CLI (`nexus/cli.py`)
Entry points for human operators:
- `nexus index` — build or update an index
- `nexus query` — interactive REPL query
- `nexus serve` — start the REST API server
- `nexus ui` — launch the browser UI directly
- `nexus init` — generate agent config files for a project
- `nexus chat` — terminal chat / agent / plan REPL
- `nexus skills ...` — list, sync, run, or scaffold skills
- `nexus status` — show index statistics

---

### RAG Engine (`nexus/rag/`)

#### Indexer
Orchestrates the full index-build pipeline:
1. Discover files via configurable include/exclude rules
2. Route each file: code parser (code files) or document splitter (docs)
3. Embed nodes in batches via the backend's embedding service
4. Write nodes to vector store and BM25 index
5. Write file hash manifest for incremental tracking

#### HybridRetriever
Combines two retrieval strategies:
- **Dense retrieval**: cosine similarity search in vector store (top-K)
- **Sparse retrieval**: BM25 keyword matching (top-K)
- Results fused with Reciprocal Rank Fusion (RRF)

This handles both semantic queries ("how does auth work?") and precise symbol queries ("find `parse_config` function").

#### Reranker
Optional cross-encoder reranking pass. Takes fused candidates from HybridRetriever and re-scores them using a local reranker model. Dramatically improves precision at top-1 through top-3.

Supported reranker backends:
- BAAI/bge-reranker (via llama-index)
- Jina Reranker (local)
- Pass-through (disabled, for speed)

#### FileWatcher
Monitors the indexed directory tree for changes using `watchdog`. On file change:
1. Compute hash of changed file
2. Compare to stored manifest
3. Delete old nodes for that file from vector + BM25 stores
4. Re-parse and re-embed only the changed file
5. Update manifest

This eliminates full rebuilds for large codebases.

---

### Code Parser (`nexus/rag/code/`)

#### TreeSitterParser
Uses `tree-sitter` with language grammar packages to produce precise ASTs for all supported languages. Replaces the regex-based approach in the previous system.

**Key advantage**: tree-sitter is error-tolerant — it produces a partial AST even for syntactically incorrect code, making it robust for work-in-progress files.

Supported languages (via tree-sitter grammars):
```
Python · TypeScript · JavaScript · TSX · JSX
Go · Rust · Java · C · C++ · C# · Ruby
PHP · Swift · Kotlin · Scala · Bash · TOML · YAML
```

#### SymbolExtractor
Walks the AST to extract named code entities:
- Functions / methods (with decorators, docstrings, signatures)
- Classes / structs / interfaces (with member list)
- Constants and type aliases
- Module-level imports (for context)

Each extracted symbol carries:
```python
@dataclass
class CodeSymbol:
    name: str
    qualified_name: str       # ClassName.method_name
    kind: SymbolKind          # function | class | method | ...
    language: str
    file_path: str
    start_line: int
    end_line: int
    source: str               # full source text
    signature: str            # first line only (for summaries)
    docstring: str | None
    decorators: list[str]
    is_entry_point: bool
```

#### NodeBuilder
Converts `CodeSymbol` objects into `TextNode` objects ready for embedding. Adds context headers and metadata suitable for retrieval.

---

### Backend Layer (`nexus/core/backends/`)

All backends implement `BackendBase`:

```python
class BackendBase(ABC):
    @abstractmethod
    async def embed(self, texts: list[str]) -> list[list[float]]: ...

    @abstractmethod
    async def complete(self, prompt: str, **kwargs) -> str: ...

    @abstractmethod
    async def stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]: ...

    @abstractmethod
    async def health_check(self) -> bool: ...
```

**LMStudioBackend**: Points to `http://localhost:1234/v1` (OpenAI-compatible). Supports batch embedding and streaming completion.

**MLXBackend**: Points to `http://localhost:8080/v1` (mlx-lm server). Apple Silicon native, fastest option on Mac.

**OllamaBackend**: Points to `http://localhost:11434`. Uses Ollama's native API with automatic batch sizing.

Backend selection is a single config key. The rest of the system never imports a specific backend.

---

### Storage Layer (`nexus/core/storage/`)

#### VectorStoreBase
Abstract interface for vector stores:
```python
class VectorStoreBase(ABC):
    @abstractmethod
    def add(self, nodes: list[TextNode]) -> None: ...

    @abstractmethod
    def query(self, embedding: list[float], top_k: int) -> list[NodeWithScore]: ...

    @abstractmethod
    def delete(self, node_ids: list[str]) -> None: ...
```

**ChromaStore** (recommended): Persistent, fast, supports metadata filtering and faceted search. Auto-persists, no serialization overhead.

**SimpleStore**: File-based JSON, no external dependency. Good for small projects (<10k nodes). Loaded fully into memory on startup.

#### BM25Index
Keyword index using `rank-bm25`. Serialized to disk alongside the vector store. Updated incrementally on file changes.

---

## Data Flow

### Index Build

```
Directory
    │
    ▼
FileFilter ──► skip rules (node_modules, .git, test files, ...)
    │
    ├──► Code files ──► TreeSitterParser ──► SymbolExtractor ──► NodeBuilder
    │
    └──► Doc files ──► SentenceSplitter (chunk_size=512, overlap=64)
                                │
                                ▼
                         TextNode[]
                                │
                    ┌───────────┴────────────┐
                    ▼                        ▼
             BackendEmbed              BM25Index.add()
             (batch=32)
                    │
                    ▼
             VectorStore.add()
                    │
                    ▼
             HashManifest.write()
```

### Query (Agent Request)

```
Agent Query
    │
    ▼
HybridRetriever
    ├──► Dense: embed query → VectorStore.query(top_k=20)
    └──► Sparse: tokenize → BM25Index.query(top_k=20)
                    │
                    ▼
             RRF Fusion (top_k=10)
                    │
                    ▼
             Reranker.rerank(top_k=5)  [optional]
                    │
                    ▼
             NodeWithScore[]
                    │
          ┌─────────┴────────────┐
          ▼                      ▼
    MCP Response          LLM Generation
    (raw context)         (with prompt template)
```

---

## Multi-Project Design

Each project gets an isolated namespace:

```
~/.nexus/indexes/
    default/               # default project
        chroma/            # vector store
        bm25.pkl           # BM25 index
        manifest.json      # file hash tracking
        meta.json          # index statistics
    projects/
        my-app/
        another-project/
```

Projects are identified by directory path. The MCP server and API accept a `project` parameter on every call.

---

## Extension Points

| What to extend | Where | How |
|----------------|-------|-----|
| New LLM backend | `nexus/core/backends/` | Subclass `BackendBase` |
| New vector store | `nexus/core/storage/` | Subclass `VectorStoreBase` |
| New language parser | `nexus/rag/code/` | Add tree-sitter grammar + extractor |
| New MCP tool | `nexus/mcp/tools/` | Register with `@mcp.tool()` |
| New API endpoint | `nexus/api/` | Add FastAPI route |

---

## Key Design Decisions

**Why tree-sitter over regex?**
Regex-based parsing fails on nested structures, multiline strings, and edge cases. Tree-sitter is a proper parser that handles all valid (and many invalid) code correctly. One parser handles all 20+ languages through grammar packages.

**Why hybrid search over pure vector?**
Pure vector search struggles with exact symbol names (e.g., `parse_config`, `UserAuthService`). BM25 handles exact matches well. The combination covers both cases with RRF providing stable fusion.

**Why MCP as primary interface?**
MCP is natively supported by Claude Code, Cline, Roo, and an increasing number of agents. It provides typed tool calls with structured responses, which is more reliable than prompt injection techniques used by older context providers.

**Why OpenAI-compatible API for backends?**
LM Studio, mlx-lm, and Ollama all expose OpenAI-compatible endpoints. Using this standard means Nexus works with any local model server without custom adapters, and can also point to cloud APIs during development if needed.
