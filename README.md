# Nexus

[中文文档](README.zh-CN.md)

Nexus is a TypeScript-first local AI coding agent. It runs entirely on local models — LM Studio, Ollama, or MLX — with no cloud dependencies. Features include a full-featured terminal UI, multi-round tool execution, RAG-based codebase retrieval, multi-agent delegation, session management, and a permission/review workflow.

> **Python V0** prototype is preserved in [`archive/`](archive/) for reference only. All active development is in this TypeScript project.

---

## Quick Start

### 1. Prerequisites

- [Bun](https://bun.sh) runtime (`curl -fsSL https://bun.sh/install | bash`)
- A running local model server — LM Studio at `http://localhost:1234/v1` is the default
- Node 18+ (only needed by TypeScript language server; Bun handles everything else)

### 2. Install dependencies & build

```zsh
bun install
bun run build
```

### 3. First-time setup

```zsh
nexus init
```

The interactive wizard will:
1. Choose a runtime: LM Studio / Ollama / OpenAI-compatible / MLX
2. Configure base URL and API key
3. Probe the runtime and list available models
4. Select a default model
5. Write config to `~/.config/nexus-v1/runtime.json`

Run `nexus init` again at any time to change settings.

### 4. Install & run

```zsh
# Option A — pre-built binary (recommended, no Bun required on target)
curl -fsSL https://gitlab.arnas.fun/lsproject/applications/nexus/-/raw/main/install.sh | sh

# Option B — npm (requires Bun on the machine)
npm install -g @liusong-ai/nexus

# Option C — build from source
bun run install-local

# Start the TUI
nexus
```

---

## CLI Commands

| Command | Description |
|---------|-------------|
| `nexus init` | First-time setup wizard |
| `nexus` / `nexus tui` | Start the terminal UI |
| `nexus run "prompt"` | Run a single query without entering the TUI |
| `nexus index` | Rebuild the RAG index for the current workspace |
| `nexus doctor` | Runtime health check and connectivity probe |
| `nexus models` | List all configured runtimes and their models |
| `nexus ping` | Probe the default model endpoint |

### nexus run — non-interactive mode

`nexus run` is designed for scripting and CI pipelines. Assistant output goes to `stdout`; tool/task metadata goes to `stderr` so pipes stay clean.

```zsh
nexus run "explain this codebase"
nexus run --quiet "summarize README.md"
nexus run --output json "list all API endpoints" | jq .
nexus run --mode agent "fix the failing test"
nexus run --readonly "what does this function do?"
echo "explain the auth flow" | nexus run
cat issue.txt | nexus run --quiet
```

| Flag | Description |
|------|-------------|
| `--quiet`, `-q` | Only print the final response (no `[tool]`/`[task]` lines) |
| `--output text\|json` | `text` streams response (default); `json` emits newline-delimited JSON events |
| `--mode chat\|agent\|plan` | Override auto-detected mode |
| `--readonly` | Allow read-only tools only (safe for untrusted pipelines) |

When no text is given and stdin is not a TTY, `nexus run` reads from stdin automatically. Pass `-` to force stdin mode.

---

## Build Commands

Run from the repository root:

```zsh
bun run build          # TypeScript compile (tsc -b)
bun run check          # Type-check only (no emit)
bun run tui            # Build + start TUI (dev mode)
bun run serve          # Build + start API bridge (http://localhost:7860)
bun run doctor         # Build + show runtime health
bun run models         # Build + list models
bun run bundle         # Build + compile standalone binary → bin/nexus
bun run install-local  # Bundle + install to ~/.local/bin/nexus
bun run reinstall      # Clean build from scratch + reinstall (use after upgrades)
bun run clean          # Remove dist/ and *.tsbuildinfo files
```

**Clean reinstall** (use when upgrading or after major changes):
```zsh
bun run reinstall
```
This removes the old binary, does a full clean build, and installs the new one.

---

## TUI Layout

```
┌─ TopBar ────────────────────────────────────────────────────────┐
│ NEXUS  v1.9.0  ~/workspace/nexus  ⎇ main  [mode]  model  sess  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  Messages / IdleScreen / HelpPane / PermissionGate / ReviewPane │
│                                                                 │
│  ↳ sub-agents  (when agent.delegate is running)                 │
│  │ ◌ sub-task title [model]                                     │
│                                                                 │
│  activity log  (last 2 events)                                  │
│  │ event text                                                   │
│                                                                 │
├─ Prompt ────────────────────────────────────────────────────────┤
│ ❯ your input here                                               │
├─ BottomBar ─────────────────────────────────────────────────────┤
│ [/] cmds  [?] help  [^C] exit          rag:vec  ctx/8k ████ 12% │
└─────────────────────────────────────────────────────────────────┘
```

The **BottomBar** shows:
- Context-sensitive key hints (changes during approval / review / streaming)
- **RAG status badge**: `rag:bm25` · `rag:240/1200` (embedding) · `rag:vec` (semantic ready)
- **Context window bar**: turns yellow at 70%, red at 90%

---

## Modes

Switch with slash commands at the prompt. In chat mode, the query is **automatically classified** to pick the best model profile.

| Command | Mode | Behaviour |
|---------|------|-----------|
| `/chat` | Chat (default) | Conversational — auto-routes to best profile per query |
| `/plan` | Plan | Analysis and planning, limited tools |
| `/agent` | Agent | Full multi-round tool loop (up to 8 rounds) |

Prompt color reflects mode: **Cyan** chat · **Yellow** plan · **Green** agent

---

## Slash Commands

| Command | Action |
|---------|--------|
| `/chat` `/plan` `/agent` | Switch mode |
| `/model` | Switch active model at runtime |
| `/theme` | Cycle themes: midnight · nord · ember · smoke |
| `/sessions` | List recent sessions |
| `/sessions <n>` | Restore session number n |
| `/index` | Rebuild RAG index for current workspace |
| `/skill` | Use a skill template |
| `/clear` | Clear conversation and return to idle |
| `/help` | Show keyboard reference |

Start typing `/` to see a suggestion list with descriptions. Use ↑↓ or Tab to navigate, Enter to confirm.

---

## Session Management

Nexus automatically saves every conversation to `~/.local/share/nexus-v1/sessions/`.

```
/sessions          → list the 10 most recent sessions with timestamps
/sessions 2        → restore session #2 (replays all messages, continues saving to that session)
```

When a session is restored, the full message history is injected into the conversation store and used as context for all subsequent queries.

---

## Keyboard Reference

### Normal input

| Key | Action |
|-----|--------|
| Enter | Submit message |
| Esc | Clear current input / cancel active skill |
| ↑ / ↓ | Navigate slash command suggestions |
| Tab | Accept highlighted suggestion |
| Ctrl+C | Exit Nexus |

### Approval mode

When a tool call requires permission, a panel appears with these options:

| Key | Action |
|-----|--------|
| Y | Allow **once** |
| T | Allow for this **task** |
| S | Allow for this **session** |
| W | Allow for this **workspace** (persists on disk) |
| N | Deny |

### Review mode

After file writes, the Review Pane shows a diff. Navigate and accept/revert:

| Key | Action |
|-----|--------|
| j / k | Scroll diff content |
| [ / ] | Previous / next file |
| a / r | Apply / revert selected file |
| A / R | Apply / revert all |

---

## Tools

| Tool | What it does |
|------|-------------|
| `workspace.describe` | Describe workspace root and top-level entries |
| `workspace.list` | List entries in a subdirectory |
| `file.read` | Read a file (full content injected into model context) |
| `file.write` | Write a file (triggers Review) |
| `file.str_replace` | Replace text inside a file (triggers Review) |
| `file.grep` | Search for a pattern across workspace files |
| `shell.run` | Run a shell command inside the workspace |
| `agent.delegate` | Delegate a sub-task to a child agent |

All file and shell tools operate within the workspace root only. Path escape attempts are blocked.

---

## RAG (Codebase Retrieval)

Nexus automatically builds a semantic index of your workspace and injects relevant code chunks into every query.

### How it works

1. **Startup**: scans the workspace and builds a BM25 keyword index (~1s for most projects)
2. **Background**: if an embedding model is configured, generates vector embeddings asynchronously
3. **Per query**: retrieves top-8 most relevant chunks (semantic if vectors ready, BM25 fallback) and injects them into the system prompt as `# Relevant Code`
4. **Incremental cache**: persisted to `~/.local/share/nexus-v1/index/<hash>/` with per-file mtime tracking — only changed files are re-embedded on restart
5. **File watcher**: monitors workspace changes at runtime, updates index without restarting

### RAG status (BottomBar)

| Badge | Meaning |
|-------|---------|
| `rag:bm25` | Keyword search active (no embedding model or embedding failed) |
| `rag:240/1200` | Vectors generating in background — progress counter |
| `rag:vec` | Full semantic search active |

### Manual index rebuild

```zsh
nexus index               # rebuild from CLI (shows embedding progress)
# or inside TUI:
/index                    # rebuild while TUI is running
```

### Embedding model setup

In `~/.config/nexus-v1/runtime.json`, add `embeddingModelId`:

```json
{
  "defaultRuntimeId": "lmstudio",
  "embeddingModelId": "text-embedding-nomic-embed-text-v1.5",
  "runtimes": [...]
}
```

The default is `text-embedding-nomic-embed-text-v1.5` (load it in LM Studio). Any OpenAI-compatible `/v1/embeddings` endpoint works.

---

## Multi-model Routing

Nexus can route different types of queries to different models based on task profile. Configure per-profile model bindings in `runtime.json`:

```json
{
  "profiles": {
    "coder":        { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-coder-30b" },
    "planner":      { "runtimeId": "lmstudio", "modelId": "qwen/qwen3.6-35b-a3b" },
    "summarizer":   { "runtimeId": "lmstudio", "modelId": "qwen/qwen3.6-35b-a3b" },
    "fast-checker": { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-4b" }
  }
}
```

In **chat mode**, each query is automatically classified using keyword heuristics:

| Profile | Triggered by |
|---------|-------------|
| `coder` | Code blocks, file paths, implement/fix/debug/refactor… |
| `planner` | plan/outline/roadmap/steps/strategy… |
| `summarizer` | summarize/explain/what is/describe… |
| `fast-checker` | Short queries (< 45 chars), check/verify… |
| `fallback-general` | Anything that doesn't score ≥ 2 signals |

In `/plan` and `/agent` mode, the user's explicit choice always overrides auto-classification. Falls back gracefully to the default runtime if no profile binding is configured.

---

## Skills

Skills are prompt templates stored in `skills/builtin/` and `~/.config/nexus-v1/skills/`. Use them with `/skill`:

```
/skill engineer      # engineering assistant persona
/skill code-review   # structured code review
/skill debug         # systematic debugging
/skill refactor      # refactoring with explanation
/skill adr           # architecture decision record
```

---

## Sub-Agent Delegation

In agent mode, the model can call `agent.delegate` to hand off a sub-task:

```
agent.delegate {"task": "Write unit tests for src/utils.ts"}
agent.delegate {"task": "Analyze API endpoints", "model": "qwen/qwen3.6-35b-a3b"}
agent.delegate {"task": "Refactor auth module", "profile": "coder"}
```

While running, the **SubtaskStrip** shows progress:
```
↳ sub-agents
│ ◌ Write unit tests for src/utils.ts   ← running
│ ✓ Analyze API endpoints               ← done
```

Sub-agents run with `policyMode: auto` (no approval prompts) and cannot delegate further.

---

## Runtime Configuration

Config is loaded in this order:

1. `$NEXUS_V1_RUNTIME_CONFIG` (env var path)
2. `~/.config/nexus-v1/runtime.json`
3. `config/runtime.json` (local project override)
4. Built-in default (LM Studio at `http://localhost:1234/v1`)

Example `~/.config/nexus-v1/runtime.json`:

```json
{
  "profile": "local-default",
  "defaultRuntimeId": "lmstudio",
  "embeddingModelId": "text-embedding-nomic-embed-text-v1.5",
  "runtimes": [
    {
      "id": "lmstudio",
      "kind": "lmstudio",
      "baseUrl": "http://localhost:1234/v1",
      "role": "primary",
      "apiKey": "lm-studio",
      "defaultModelId": "qwen/qwen3.6-35b-a3b"
    }
  ],
  "profiles": {
    "coder": { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-coder-30b" }
  }
}
```

Supported runtime kinds: `lmstudio` · `openai-compatible` · `ollama` · `mlx`

---

## API Bridge (IDE Integration)

Nexus includes an HTTP server for VS Code and other IDE integrations.

```zsh
bun run serve          # starts on http://localhost:7860
NEXUS_API_PORT=8080 bun run serve   # custom port
```

### Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/v1/health` | Server health, version, runtime list |
| GET | `/v1/models` | Available models across all runtimes |
| GET | `/v1/nexus/probe` | Model reachability probe |
| POST | `/v1/nexus/chat` | Chat — SSE stream (OpenAI delta format) |
| POST | `/v1/nexus/agent` | Agent — SSE stream of QueryEvents |
| POST | `/v1/nexus/plan` | Plan — SSE stream of QueryEvents |
| POST | `/v1/nexus/cancel` | Abort active task |
| POST | `/v1/nexus/approve` | Approve/deny pending tool permission |
| POST | `/v1/nexus/review/apply` | Apply all pending file changes |
| POST | `/v1/nexus/review/revert` | Revert all pending file changes |

All responses include `Access-Control-Allow-Origin: *` for VS Code webview compatibility.

---

## Project Structure

```
nexus/
├── apps/
│   ├── cli/                   # Terminal UI (React + Ink)
│   │   └── src/
│   │       ├── index.ts       # Bootstrap, tool registry, RAG, render loop
│   │       ├── App.tsx        # Root component
│   │       ├── version.ts     # APP_VERSION
│   │       └── ui/            # TopBar, BottomBar, Prompt, MessagesPane …
│   └── api/                   # HTTP bridge server (IDE integration)
│       └── src/index.ts       # Bun HTTP server — REST + SSE
├── packages/
│   ├── types/                 # Branded types (TraceId, SessionId …)
│   ├── event-protocol/        # QueryEvent union and stream contract
│   ├── query-engine/          # LLM session loop, tool dispatch, ctx compression
│   ├── state-store/           # Immutable AppState + event reducer
│   ├── tool-runtime/          # ToolRegistry, ToolResult, defineTool()
│   ├── permission-pipeline/   # Permission scopes and resolution
│   ├── review-model/          # Diff review, apply/revert
│   ├── rag-index/             # Native TS RAG: BM25 + LM Studio embeddings
│   ├── services/              # Runtime config, gateway adapters, model registry
│   ├── bootstrap-runtime/     # Kernel assembly, config loading, doctor
│   ├── design-system/         # Theme tokens and glyphs
│   ├── model-routing/         # Profile → model ID routing + auto-classification
│   ├── task-state/            # Task lifecycle FSM
│   └── project-routing/       # Workspace identity helpers
├── config/                    # Runtime config templates
├── docs/                      # Architecture and design docs (zh-CN)
├── skills/                    # Built-in skill templates
├── stubs/                     # Type stubs for untyped deps
├── archive/                   # Python V0 prototype (frozen)
├── package.json               # Bun workspace root
├── tsconfig.json              # TypeScript project references
└── CHANGELOG.md
```

---

## Packaging

Nexus compiles to a single self-contained native binary — no Bun, Node, or npm required on the target.

```zsh
bun run bundle                          # → bin/nexus (~61 MB, macOS arm64)
bun run install-local                   # install to ~/.local/bin/nexus
bun run reinstall                       # clean rebuild + reinstall

# Distribute
scp bin/nexus user@remote:~/.local/bin/nexus
tar -czf nexus-macos-arm64.tar.gz -C bin nexus
```

Cross-compilation: use `--target` flag — see [Bun bundler docs](https://bun.sh/docs/bundler/executables).
