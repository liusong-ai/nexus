# Nexus — Claude Code Integration Guide

This file is read automatically by Claude Code when working in this repository.

## Project Overview

Nexus is a TypeScript-first local AI coding agent. It runs entirely on local models (LM Studio, Ollama, MLX) with no cloud dependencies. The project provides a full-featured terminal UI, multi-round tool execution, RAG-based codebase retrieval, multi-agent delegation, and a permission/review workflow.

> The Python V0 prototype is preserved in `archive/` for reference only. All active development is in the TypeScript V1 codebase at the repository root.

## Repository Structure

```
nexus/
├── apps/
│   └── cli/                   # Terminal UI entry point (Ink + React)
│       └── src/
│           ├── index.ts        # Bootstrap, tool registry, RAG, render loop
│           ├── App.tsx         # Root UI component
│           ├── version.ts      # APP_VERSION constant
│           └── ui/             # BottomBar, TopBar, Prompt, PermissionGate …
├── packages/
│   ├── types/                  # Shared branded types (TraceId, SessionId …)
│   ├── event-protocol/         # QueryEvent union and stream contract
│   ├── query-engine/           # LLM loop: tool dispatch, context compression
│   ├── state-store/            # Immutable AppState + store
│   ├── tool-runtime/           # ToolRegistry, ToolResult, defineTool()
│   ├── permission-pipeline/    # Permission scopes and resolution
│   ├── services/               # Runtime config, gateway adapters, model registry
│   ├── rag-index/              # Native TS RAG: BM25 + LM Studio embeddings
│   ├── bootstrap-runtime/      # Kernel assembly and config loading
│   ├── design-system/          # Theme tokens and glyphs
│   ├── model-routing/          # Profile → model ID routing
│   ├── review-model/           # Diff review, apply/revert
│   ├── task-state/             # Task lifecycle FSM
│   └── project-routing/        # Project-level routing helpers
├── docs/                       # Design docs and ADRs (zh-CN)
├── config/                     # Runtime config templates
├── skills/                     # Built-in skill templates (.md)
├── stubs/                      # Type stubs for untyped deps
├── vscode-extension/           # VS Code extension (IDE bridge)
├── design_handoff_nexus_tui/   # UI design reference files
└── archive/                    # Python V0 prototype (frozen, reference only)
```

## Key Conventions

### Monorepo
Bun workspaces. All packages live under `packages/`, the CLI app under `apps/cli/`. TypeScript project references are wired in root `tsconfig.json`.

### TypeScript
`strict: true` + `exactOptionalPropertyTypes: true`. Optional fields typed `T | undefined`; use conditional spreads `...(x !== undefined ? { field: x } : {})` instead of direct assignment when the field is optional.

### Event Stream
All query engine output flows as `QueryEvent` — a discriminated union. Consumers call `for await (const event of engine.run(...))`. Never buffer the full response.

### Tool System
Tools are registered with `defineTool()` from `@nexus-v1/tool-runtime`. `ToolResult` has two content fields:
- `summary` — short label shown in the UI tools panel
- `output` — full content injected into model conversation context (up to 20k chars)

### RAG
`@nexus-v1/rag-index` provides BM25 + LM Studio embedding retrieval. The index is built at startup, vectors are generated in the background, and the cache is incremental (only changed files re-embed). Top-8 chunks are injected into each query's system prompt.

### No Side Effects at Import
Module-level code must not start servers, open files, or make network calls. Everything is initialized lazily.

## Development Commands

```bash
# Install dependencies
bun install

# Type-check (no emit)
bun run check

# Build + run TUI
bun run tui

# Build standalone binary and install to ~/.local/bin/nexus
bun run install-local

# Run doctor (runtime probe)
bun run doctor
```

## Versioning
Version is set in `apps/cli/src/version.ts`. Update it and add a CHANGELOG entry before every release commit.

## Archive
The Python V0 codebase lives in `archive/`. Do not modify it. It uses LlamaIndex + FastAPI + FastMCP. Refer to `archive/CLAUDE.md` for its conventions.
