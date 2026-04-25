# Nexus V0 Archive

This directory contains the original Python prototype of Nexus. It is **frozen** — no further development happens here.

## What's here

| Path | Description |
|------|-------------|
| `nexus/` | Python source (LlamaIndex + FastAPI + FastMCP) |
| `tests/` | pytest unit and integration tests |
| `docs/` | V0 documentation |
| `config/` | V0 runtime config templates |
| `scripts/` | Build and packaging scripts |
| `pyproject.toml` | Python package definition |

## Why archived

The V1 TypeScript rewrite at the repository root supersedes V0. V1 removes all Python dependencies, ships as a standalone binary, and includes native RAG, a full Ink terminal UI, and a permission/review workflow.

See the root `README.md` and `docs/` for the current project.
