# Nexus

Nexus is a TypeScript-first local AI coding agent. It runs entirely on local models (LM Studio, Ollama, MLX) and provides a full-featured terminal UI, multi-round tool execution, RAG-based codebase retrieval, multi-agent delegation, and a permission/review workflow.

> **Python V0** prototype is preserved in [`archive/`](archive/) for reference. This repository root is the V1 TypeScript project.

---

## Quick Start

### 1. Prerequisites

- [Bun](https://bun.sh) runtime
- A running local model server (LM Studio at `http://localhost:1234/v1` is the default)
- Node 18+ (for type checking only; Bun is used for execution)

### 2. Build

```zsh
bun install
bun run build
```

### 3. First-time setup

```zsh
nexus init
```

This interactive wizard will:
1. Ask you to choose a runtime (LM Studio / Ollama / OpenAI / OpenAI-compatible / MLX)
2. Configure the base URL and API key
3. Probe the runtime and list available models
4. Let you select a default model
5. Write `~/.config/nexus-v1/runtime.json`

Run `nexus init` again at any time to change your settings.

### 4. Start the TUI

```zsh
# After registering the system command (see below):
nexus

# Or directly:
bun run tui

# Or with the full path:
/Users/aistation/.bun/bin/bun apps/cli/dist/index.js tui
```

### 4. Register the system command

A `nexus` launcher is pre-registered at `~/.local/bin/nexus` (which is on `$PATH`). You can also call it directly:

```zsh
nexus          # start TUI
nexus doctor   # runtime health check
nexus models   # list available models
nexus ping     # probe default model
```

> **Note:** If the Python Nexus venv is active in your current terminal, `.venv/bin/nexus` takes priority on PATH. Open a new terminal (without the venv) and `nexus` will resolve to V1.

---

## CLI Commands

| Command | Description |
|---------|-------------|
| `nexus init` | **First-time setup** — choose runtime, model, write config |
| `nexus` | Start the terminal UI (default) |
| `nexus tui` | Same as above |
| `nexus doctor` | Show runtime bootstrap health and connectivity |
| `nexus models` | List all configured runtimes and their models |
| `nexus ping` | Probe the default model endpoint |
| `nexus run "prompt"` | Run a single query without entering TUI |
| `nexus --help` | Show command reference |

---

## TUI Operations Manual

### Layout Overview

```
┌─ TopBar ──────────────────────────────────────────────────────┐
│ NEXUS  v1.2.0  /workspace/path  ⎇ main  model  status  sess  │
├───────────────────────────────────────────────────────────────┤
│                                                               │
│  Messages / IdleScreen / HelpPane / PermissionGate /          │
│  ReviewPane                                                   │
│                                                               │
│  ↳ sub-agents  (when agent.delegate is running)               │
│  │ ◌ sub-task title [model]                                   │
│                                                               │
│  activity log  (last 2 events)                                │
│  │ event text                                                  │
│                                                               │
├─ Prompt ──────────────────────────────────────────────────────┤
│ ❯ your input here                                             │
├─ BottomBar ───────────────────────────────────────────────────┤
│ [context-sensitive key hints]                                 │
└───────────────────────────────────────────────────────────────┘
```

### Idle Screen

When you first open Nexus (no messages yet), the Idle Screen is shown. It displays the ASCII NEXUS logo, the current runtime label, and a quick-command grid.

Type any message and press **Enter** to start.

---

### Modes

Switch modes with slash commands at the prompt:

| Command | Mode | Behaviour |
|---------|------|-----------|
| `/chat` | Chat (default) | Conversational responses, no tool loop |
| `/plan` | Plan | Analysis and planning, limited tools |
| `/agent` | Agent | Full multi-round tool loop (up to 8 rounds) |

The prompt bar color changes to reflect the current mode:
- **Cyan** — chat
- **Yellow** — plan
- **Green** — agent

---

### Slash Commands

Type these at the prompt and press **Enter**:

| Command | Action |
|---------|--------|
| `/help` | Show keyboard reference (press any key to dismiss) |
| `/chat` | Switch to chat mode |
| `/plan` | Switch to plan mode |
| `/agent` | Switch to agent mode |
| `/clear` | Clear all messages and reset to idle screen |

---

### Keyboard Reference

#### Normal Input

| Key | Action |
|-----|--------|
| Type text | Build up your message |
| **Enter** | Submit message |
| **Backspace** | Delete last character |
| **Esc** | Clear current input |
| **Ctrl+C** | Exit Nexus |

#### Approval Mode

When an agent tool call requires permission, a bordered approval panel appears. The BottomBar shows available options:

| Key | Action |
|-----|--------|
| **Y** | Allow this call **once** |
| **T** | Allow for the current **task** |
| **S** | Allow for this **session** |
| **W** | Allow for this **workspace** (persists across tasks) |
| **N** | **Deny** this call |

> Session-level and workspace-level approvals are cached: the same tool will not prompt again within the chosen scope.

#### Review Mode

After a tool writes or modifies files, the Review Pane appears showing a diff for each changed file. Navigate and accept/revert individually or all at once:

| Key | Action |
|-----|--------|
| **j** / **↓** | Next file |
| **k** / **↑** | Previous file |
| **a** | Apply selected file change |
| **r** | Revert selected file change |
| **A** | Apply all pending changes |
| **R** | Revert all pending changes |

---

### Tools

The agent can use these built-in tools (in agent mode or when invoked directly):

| Tool | What it does |
|------|-------------|
| `workspace.describe` | Describe the workspace root and top-level entries |
| `workspace.list` | List entries in a subdirectory |
| `file.read` | Read a file inside the workspace |
| `file.write` | Write a file (triggers Review) |
| `file.str_replace` | Replace text inside a file (triggers Review) |
| `file.grep` | Search for a text pattern across workspace files |
| `shell.run` | Run a shell command inside the workspace |
| `agent.delegate` | Delegate a sub-task to a child agent |

All file and shell tools operate **within the workspace root only**. Attempts to escape via `../../` paths are blocked.

#### Direct Tool Invocation

You can call a tool directly from the prompt using:

```
/tool workspace.list {"path": "src"}
/tool file.grep {"pattern": "useState", "path": "src"}
/tool shell.run {"command": "ls -la"}
/tool agent.delegate {"task": "Summarize the API surface of query-engine"}
```

---

### Sub-Agent Delegation

In agent mode, the model can call `agent.delegate` to hand off a sub-task to a child agent:

```
/tool agent.delegate {"task": "Write unit tests for src/utils.ts"}
/tool agent.delegate {"task": "Analyze API endpoints", "model": "qwen/qwen3.6-35b-a3b"}
```

While a sub-agent runs, the **SubtaskStrip** appears below the messages:

```
↳ sub-agents
│ ◌ Write unit tests for src/utils.ts         ← running
│ ✓ Analyze API endpoints                     ← completed
│ ✗ Some other task                           ← failed
```

Sub-agents:
- Run with `policyMode: auto` (no approval prompts)
- Cannot delegate further (recursive delegation is blocked)
- Return their final response (up to 500 chars) to the parent conversation

---

### Runtime Configuration

Nexus V1 reads config from (in order):

1. `$NEXUS_V1_RUNTIME_CONFIG` environment variable path
2. `V1/config/runtime.json`
3. `config/nexus.yaml` (legacy Python Nexus format)
4. Built-in default (LM Studio at `http://localhost:1234/v1`)

Example `V1/config/runtime.json`:

```json
{
  "profile": "local-default",
  "defaultRuntimeId": "lmstudio",
  "runtimes": [
    {
      "id": "lmstudio",
      "kind": "lmstudio",
      "baseUrl": "http://localhost:1234/v1",
      "role": "primary",
      "apiKey": "1234",
      "defaultModelId": "qwen/qwen3.6-35b-a3b"
    }
  ]
}
```

Supported runtime kinds: `lmstudio`, `openai-compatible`, `ollama`, `mlx`.

Before each submit, Nexus probes all configured runtimes and picks the first available one. Results are cached for 30 seconds.

---

## Packaging & Distribution

Nexus V1 can be compiled into a single self-contained native binary using Bun's `--compile` flag. No Bun, Node, or npm installation required on the target machine.

### Build a standalone binary

```zsh
bun run bundle
# Output: bin/nexus  (~61 MB, macOS arm64)
```

### Install the binary locally

```zsh
bun run install-local
# Compiles and installs to ~/.local/bin/nexus
```

### Distribute to another machine

```zsh
# Build
bun run bundle

# Copy to target machine (example)
scp bin/nexus user@remote:~/.local/bin/nexus

# Or create a release archive
tar -czf nexus-macos-arm64.tar.gz -C bin nexus
```

> **Platform note:** The binary is platform-specific (macOS arm64 on Apple Silicon). To build for a different target, use `--target` — see [Bun cross-compilation docs](https://bun.sh/docs/bundler/executables).

### How it works

1. `tsc -b` compiles all TypeScript workspace packages to `dist/`
2. `bun build --compile` bundles the compiled JS (148+ modules including workspace packages and npm deps) into a single native executable
3. `react-devtools-core` (an ink dev-only dependency) is stubbed via `stubs/react-devtools-core/` workspace package

---

## API Bridge (IDE / VS Code)

Nexus V1 includes an HTTP server that exposes the query engine over a REST+SSE interface. This is the integration point for the VS Code extension and any other IDE adapter.

### Start the server

```zsh
cd V1
bun run serve          # build + start API bridge on http://localhost:7860
```

Override the port with `NEXUS_API_PORT=8080 bun run serve`.

### Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/health` | Server health — returns version, runtime config, and runtime list |
| `GET` | `/v1/models` | List available models from all configured runtimes |
| `GET` | `/v1/nexus/probe` | Probe model reachability across all configured runtimes |
| `GET` | `/v1/projects/health` | Workspace path check (legacy VS Code extension compat) |
| `POST` | `/v1/nexus/chat` | **Chat** — SSE stream in OpenAI delta format |
| `POST` | `/v1/nexus/agent` | **Agent** — SSE stream of V1 QueryEvents |
| `POST` | `/v1/nexus/plan` | **Plan** — SSE stream of V1 QueryEvents |
| `POST` | `/v1/nexus/cancel` | Abort the active task |
| `POST` | `/v1/nexus/approve` | Approve or deny a pending tool permission request |
| `POST` | `/v1/nexus/review/apply` | Apply all pending file changes from the last review |
| `POST` | `/v1/nexus/review/revert` | Revert all pending file changes from the last review |

### Request format (agent / plan)

```json
POST /v1/nexus/agent
{
  "messages": [
    { "role": "user", "content": "Refactor the auth module to use async/await" }
  ],
  "workspace_root": "/path/to/project",
  "model": "qwen/qwen3.6-35b-a3b",
  "require_approval": true
}
```

The server extracts the last `user` message as the query text. `workspace_root` scopes all file tools to that directory. When `require_approval` is `true` (default), high-risk tool calls emit a `permission.request` event and block until `POST /v1/nexus/approve` is called.

### Request format (chat)

```json
POST /v1/nexus/chat
{
  "messages": [
    { "role": "user", "content": "Explain the query engine architecture" }
  ],
  "model": "qwen/qwen3.6-35b-a3b"
}
```

### SSE stream — chat mode

Chat mode emits OpenAI-compatible delta chunks so the legacy VS Code extension works without changes:

```
data: {"choices":[{"delta":{"content":"The query engine"}}]}
data: {"choices":[{"delta":{"content":" is a..."}}]}
data: [DONE]
```

### SSE stream — agent / plan mode

Agent and plan modes emit V1 `QueryEvent` objects directly:

```
data: {"version":"v1","type":"task.created","payload":{"taskId":"task_abc","mode":"agent","title":"Refactor auth module",...}}
data: {"version":"v1","type":"task.state","payload":{"from":"created","to":"running",...}}
data: {"version":"v1","type":"tool.call","payload":{"toolName":"file.read","intent":"Read auth.ts",...}}
data: {"version":"v1","type":"permission.request","payload":{"requestId":"req_xyz","toolName":"file.write",...}}
data: {"version":"v1","type":"permission.resolved","payload":{"decision":"allow",...}}
data: {"version":"v1","type":"tool.result","payload":{"status":"success",...}}
data: {"version":"v1","type":"message.delta","payload":{"text":"I've refactored..."}}
data: {"version":"v1","type":"task.completed","payload":{"outcome":"success","durationMs":4200}}
```

### Approve a pending tool call

When a `permission.request` event arrives, the IDE must call approve before the stream continues:

```json
POST /v1/nexus/approve
{ "request_id": "req_xyz", "approved": true }
```

### Cancel the active task

```json
POST /v1/nexus/cancel
{}
```

### Apply or revert file changes

After a `review.changes` event the IDE can accept or discard the proposed edits:

```json
POST /v1/nexus/review/apply    // write changes to disk
POST /v1/nexus/review/revert   // discard, restore originals
```

### CORS

All responses include `Access-Control-Allow-Origin: *`, so VS Code webviews can call the bridge directly without a proxy.

---

## Development Commands

```zsh
cd V1

bun run build          # TypeScript compile (tsc -b)
bun run tui            # build + start TUI
bun run serve          # build + start API bridge (http://localhost:7860)
bun run doctor         # build + show runtime health
bun run models         # build + list models
bun run ping           # build + probe default model
bun run bundle         # build + compile standalone binary → bin/nexus
bun run install-local  # bundle + install to ~/.local/bin/nexus
bun run clean          # remove dist/ and .tsbuildinfo files
```

---

## Project Structure

```
V1/
├── apps/
│   ├── api/                  # HTTP bridge server (IDE / VS Code integration)
│   │   └── src/
│   │       └── index.ts      # Bun HTTP server — REST + SSE endpoints
│   └── cli/                  # Terminal UI entrypoint (React + Ink)
│       └── src/
│           ├── index.ts      # CLI entry, tool registry, TUI bootstrap
│           ├── App.tsx       # Root TUI component
│           └── ui/           # UI components
│               ├── TopBar.tsx
│               ├── BottomBar.tsx
│               ├── Prompt.tsx
│               ├── IdleScreen.tsx
│               ├── MessagesPane.tsx
│               ├── PermissionGate.tsx
│               ├── ReviewPane.tsx
│               ├── ActivityStrip.tsx
│               ├── SubtaskStrip.tsx
│               └── HelpPane.tsx
├── packages/
│   ├── types/                # Base types (IDs, timestamps)
│   ├── event-protocol/       # QueryEvent stream contracts
│   ├── task-state/           # Task lifecycle state machine
│   ├── query-engine/         # Session loop + tool loop
│   ├── tool-runtime/         # Tool registry + execution
│   ├── permission-pipeline/  # Allow/deny/ask policy evaluator
│   ├── review-model/         # Apply/revert review groups
│   ├── state-store/          # AppState + event reducer
│   ├── services/             # Model gateway + runtime adapters
│   ├── bootstrap-runtime/    # Kernel + doctor
│   ├── model-routing/        # Routing decisions + capability profiles
│   ├── design-system/        # Midnight theme tokens + glyphs
│   └── project-routing/      # Workspace/project identity
├── config/
│   ├── runtime.json          # Active runtime config
│   └── runtime.example.json  # Example config
├── docs/                     # Architecture docs
├── nexus                     # Launcher script (symlinked to ~/.local/bin/nexus)
└── CHANGELOG.md
```
