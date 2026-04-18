# RAG Engine

## Overview

Nexus uses a **hybrid retrieval** pipeline that combines dense vector search with sparse BM25 keyword search. Results are fused with Reciprocal Rank Fusion (RRF) and optionally reranked with a cross-encoder.

This approach outperforms pure vector search in two critical agent scenarios:
- **Semantic queries**: "how does authentication work?" → vector search dominates
- **Symbol queries**: "find `parse_config` function" → BM25 dominates

---

## Indexing

### File Classification

When indexing a directory, Nexus classifies each file:

| Type | Treatment | Examples |
|------|-----------|---------|
| **Code** | Tree-sitter parse → symbol extraction | `.py`, `.ts`, `.go`, `.rs`, `.java` |
| **Documentation** | Sentence splitting (chunk_size=512) | `.md`, `.txt`, `.rst` |
| **Structured** | Key-value aware chunking | `.json`, `.yaml`, `.toml` |
| **Skipped** | Not indexed | `node_modules/`, `.git/`, test files, minified JS |

### Skip Rules

Default skip patterns (configurable):
```yaml
index:
  skip_dirs:
    - node_modules
    - .git
    - .venv
    - venv
    - __pycache__
    - dist
    - build
    - .next
    - target          # Rust/Java build dir

  skip_patterns:
    - "*.test.ts"
    - "*.spec.js"
    - "*_test.py"
    - "test_*.py"
    - "*.min.js"
    - "*.min.css"
    - "*.lock"        # package-lock.json, Cargo.lock
    - "*.map"         # source maps
```

### Code Indexing

Nexus uses **tree-sitter** to parse code files into symbols. Each symbol becomes a separate indexed node.

#### Supported Languages

| Language | Grammar Package | Symbol Types |
|----------|----------------|-------------|
| Python | `tree-sitter-python` | function, class, method, decorator |
| TypeScript | `tree-sitter-typescript` | function, class, interface, type alias |
| JavaScript | `tree-sitter-javascript` | function, class, arrow function |
| TSX/JSX | `tree-sitter-typescript` | components, hooks |
| Go | `tree-sitter-go` | function, method, struct, interface |
| Rust | `tree-sitter-rust` | fn, struct, enum, impl, trait |
| Java | `tree-sitter-java` | class, method, interface |
| C | `tree-sitter-c` | function, struct |
| C++ | `tree-sitter-cpp` | function, class, method |
| C# | `tree-sitter-c-sharp` | class, method, interface |
| Ruby | `tree-sitter-ruby` | method, class, module |
| PHP | `tree-sitter-php` | function, class, method |
| Swift | `tree-sitter-swift` | function, class, struct, protocol |
| Kotlin | `tree-sitter-kotlin` | function, class, object |
| Bash | `tree-sitter-bash` | function |

#### Symbol Metadata

Each symbol node carries:
```python
{
  "name": "parse_config",
  "qualified_name": "ConfigLoader.parse_config",
  "kind": "method",
  "language": "python",
  "file_path": "nexus/core/config.py",
  "start_line": 42,
  "end_line": 67,
  "signature": "def parse_config(self, path: Path) -> NexusConfig:",
  "docstring": "Load and validate YAML config from path.",
  "is_entry_point": false
}
```

#### Node Content Format

```
# File: nexus/core/config.py | Symbol: ConfigLoader.parse_config (method, lines 42-67)

def parse_config(self, path: Path) -> NexusConfig:
    """Load and validate YAML config from path."""
    with open(path) as f:
        data = yaml.safe_load(f)
    return NexusConfig(**data)
```

### Document Indexing

Documentation files are split at sentence boundaries with overlap:

```yaml
index:
  doc_chunk_size: 512       # tokens per chunk
  doc_chunk_overlap: 64     # overlapping tokens between chunks
```

### Tuning Index Configuration

```yaml
index:
  skip_dirs: [...]
  skip_patterns: [...]
  doc_chunk_size: 512
  doc_chunk_overlap: 64
  max_symbol_tokens: 1024   # truncate very large symbols
  min_symbol_lines: 3       # skip trivial one-liners
  include_file_summary: true  # add one summary node per file
  include_imports: true       # include import statements in symbol context
```

---

## Retrieval

### Hybrid Search

Every query runs both retrievers in parallel:

```
Query: "how does the config loader parse YAML?"
       │
       ├──► Dense Retriever
       │    embed(query) → cosine_similarity → top-20 nodes
       │
       └──► Sparse Retriever (BM25)
            tokenize(query) → BM25 score → top-20 nodes
                    │
                    ▼
             RRF Fusion
             score(d) = Σ 1 / (k + rank_i(d))
             where k=60 (standard RRF constant)
                    │
                    ▼
             Top-10 fused candidates
```

### Reciprocal Rank Fusion (RRF)

RRF combines ranked lists without requiring score normalization:

```
For each document d:
  rrf_score(d) = 1/(60 + dense_rank(d)) + 1/(60 + sparse_rank(d))
```

Documents appearing in both lists get a bonus. Documents only in one list still contribute. The constant 60 controls the relative weight of high vs. low ranked items.

### Query Configuration

```yaml
query:
  top_k: 5               # final results returned to agent
  dense_top_k: 20        # candidates from vector search
  sparse_top_k: 20       # candidates from BM25 search
  use_reranker: false    # enable cross-encoder reranking
  reranker_top_k: 10     # candidates passed to reranker (if enabled)
```

---

## Reranking

Cross-encoder reranking improves precision at the cost of latency. A cross-encoder model reads the query and each candidate together and produces a relevance score, which is more accurate than the embedding-based similarity.

Enable in config:
```yaml
query:
  use_reranker: true
  reranker_model: "BAAI/bge-reranker-base"  # local, ~1.1GB
  reranker_top_k: 10   # re-score top-10, return top-5
```

Available reranker models:
| Model | Size | Speed | Quality |
|-------|------|-------|---------|
| `BAAI/bge-reranker-base` | 1.1GB | fast | good |
| `BAAI/bge-reranker-large` | 1.3GB | medium | better |
| `jinaai/jina-reranker-v2-base-multilingual` | 305MB | fast | good, multilingual |

Reranking adds ~100-500ms per query depending on hardware and model.

---

## Incremental Indexing

Nexus tracks file changes with a SHA-256 hash manifest:

```json
{
  "nexus/core/config.py": {
    "hash": "a3f8...",
    "last_indexed": "2026-04-17T14:32:01Z",
    "node_ids": ["node-001", "node-002", "node-003"]
  }
}
```

When `nexus index` is run again:
1. Compute hash of each file
2. Compare to manifest
3. For changed files: delete old nodes → re-parse → re-embed → update manifest
4. For new files: parse → embed → add to manifest
5. For deleted files: delete nodes → remove from manifest

Only changed files are re-embedded. A change to one 100-line file in a 10,000-symbol index takes seconds, not minutes.

---

## File Watcher

The file watcher applies incremental indexing automatically on save:

```bash
nexus watch --root /path/to/project
```

Uses `watchdog` to monitor the filesystem. Debounced by 2 seconds to avoid re-indexing mid-save.

---

## Multi-Project Management

Each project has an isolated index namespace:

```bash
# Index project A
nexus index --root /path/to/project-a

# Index project B
nexus index --root /path/to/project-b

# Query project A specifically
nexus query "how does auth work?" --project project-a

# List all indexes
nexus status --all
```

MCP and API calls also accept a `project` parameter to switch context per-request.
