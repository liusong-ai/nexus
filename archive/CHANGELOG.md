# Changelog

All notable changes to Nexus are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

### Added

#### V1 Project Kickoff
- Added a dedicated repository-root `V1/` workspace for the TypeScript-first rewrite instead of continuing the next-generation architecture inside the legacy Python package tree
- Created a full `V1/docs/` planning set covering product plan, background, design system, event protocol, task state, permission model, bootstrap/runtime, tool system, state store, services layer, terminal UI architecture, review model, plugin SDK, multi-agent orchestration, sandbox model, model routing, ADR index, and implementation roadmap
- Added the initial V1 monorepo scaffold with `apps/cli` and the first set of core `packages/*` directories and TypeScript workspace configuration
- Extended the V1 workspace with the first interactive React + Ink terminal shell, including a local composer buffer, Enter-to-submit query flow, state-store wiring, and Bun-first CLI scripts for `doctor`, `models`, `ping`, and `tui`
- Extended the V1 workspace with the first bottom-layer agent loop:
  - `tool-runtime` registry and execution reports
  - `permission-pipeline` policy evaluation
  - explicit `/tool ...` parsing in `query-engine`
  - review-change emission
  - interactive `Y / N` approval handling in the TUI
  - minimal `A / R` review actions for newly created file changes
- Extended the V1 core with the next real tool/runtime slice:
  - `file.read`
  - `file.write`
  - `file.str_replace`
  - `shell.run`
- Extended the V1 review layer from passive metadata into filesystem-backed apply/revert actions for file-change reviews
- Extended the V1 permission layer with scope-aware overrides and timeout-ready request semantics
- Extended the V1 query engine with the first bounded multi-round tool loop by detecting `/tool ...` directives in model output and reinjecting tool summaries into the conversation
- Extended the V1 tool surface with:
  - `workspace.list`
  - `file.grep`
- Extended the V1 TUI approval flow with scoped allow actions (`once / task / session / workspace`)
- Extended the V1 review flow with selected-item navigation and per-item apply/revert, while preserving remaining review items in the store after partial actions

#### Core — Project Routing Hardening (PI-5)
- `resolve_project_name()` now treats file paths as first-class inputs: when a file path is passed, Nexus resolves the effective project from the parent directory rather than the filename itself
- If a file lives inside a Git repository, project-name inference prefers the Git top-level folder name, improving routing for nested files and editor-driven requests
- Added dedicated regression coverage for explicit project names, directory paths, file paths, metadata backfill, and Git top-level fallback

#### Regression Coverage — Routing, Grounding, and Patch Apply (RL-2 / BG-5)
- Added regression tests for nested Git repositories, project metadata root backfill, verified repository trees, and agent guardrails that forbid presenting undocumented paths as verified structure
- Added API coverage to lock explicit `model` passthrough for `/v1/nexus/chat`, `/v1/nexus/agent`, and `/v1/nexus/plan`
- Added Anthropic proxy tests covering explicit-model passthrough in both standard and streaming `/v1/messages` flows
- Added Node-side extension tests for patch parsing, patch application, workspace-scoped session keys, and revert behavior for newly created files

### Changed

#### VS Code Extension — Session Recovery + Cleaner Chrome
- Removed the always-visible workspace root/source strip from the top of the sidebar so the composer opens into a cleaner chat-first layout
- Assistant message recovery now normalizes stale session state on load: empty assistant placeholders are discarded, and meaningful unfinished assistant messages are marked completed instead of rendering an idle `Working…` state on startup
- The extension now only refreshes streaming assistant timers while an active request is in flight, preventing “phantom working” indicators in restored idle sessions
- Startup model refresh failures are now logged to the `Nexus` output channel instead of rendering a fake assistant error message in the chat stream
- The extension now prefers `http://127.0.0.1:7860` as the default local API URL and auto-detects a running Nexus API on `7860` or `8000` before the panel loads
- Remaining extension fallbacks and placeholders that still referenced `http://127.0.0.1:8000` were aligned to `7860`, preventing worktree refreshes and empty panels from silently targeting the wrong local port

#### VS Code Extension — Debug Disclosure (AG-3)
- Detailed audit traces are now disclosed only inside debug mode as a `Debug trace` section under `Thought process`, rather than mixing low-level tool metadata into the default answer view

#### Web UI — Review Changes Convergence (WB-4)
- When a response already includes structured `file_change` cards, the Web UI no longer appends a second worktree card for the same turn, reducing duplicate change-review surfaces
- Web UI chat history is now scoped per selected project so restored sessions do not bleed across repositories
- The project page `重新索引 / Reindex` action now reuses the project's known `workspace_root`, backfills it from status when needed, and starts immediately instead of failing with a root-path prompt that had nowhere to type
- `Review changes` now renders task-scoped file edits with inline diff disclosures, bringing the Web UI closer to the extension's diff-first review flow
- `/ui/api/worktree` now scopes git status to the active chat project's workspace root so review cards no longer leak changes from the Nexus service repository when the current project is a nested subdirectory
- Project health banners now include actionable reasons and next-step affordances (`开始索引 / 重新索引 / 绑定目录`) rather than showing a raw status label only

#### Web UI — Service Port Clarity
- The Services panel now reflects the actual embedded REST API port used by `nexus ui` instead of leaving the old `8000` port in the editable field
- When the REST API is embedded in the current UI process, host/port/start/stop controls are disabled and labeled as informational rather than actionable

#### Claude / Anthropic Proxy — Explicit Model Selection
- `/v1/messages` now honors the client-provided `model` in both standard and streaming flows and only falls back to `backend.llm_model` when the client omits a model entirely
- Responses from the Anthropic-compatible proxy now report the actual model used for the request, fixing cases where Claude Code selected `openai/gpt-oss-20b` but the proxy still ran the configured Qwen model

### Planned
- Integration tests (requires running backend)
- `nexus/rag/pipeline.py` — full RAG query pipeline with LLM generation
- ChromaDB integration tests
- mypy strict pass on all modules

---

## [0.5.5] — 2026-04-21

### Added

#### Agent — Model Capability Detection + Text-Mode ReAct Fallback (AG-12)
- Before the first LLM call for any model, Nexus probes whether the backend supports the OpenAI `tools` parameter; the result is cached per model name for the lifetime of the process
- Models that return a 400/422 error with tool-related keywords automatically fall back to **text-mode ReAct**: the agent describes all available tools in the system prompt and parses `<tool_call>` XML blocks from the model’s plain-text output
- All SSE events (`tool_call`, `tool_result`, `file_change`, `audit_log`, `task_state`) are emitted identically in both modes — the UI shows the same tool activity regardless of whether the model uses native function calling
- `<tool_call>` blocks are stripped from the visible text before sending `text` SSE events, so the user never sees raw XML in the chat
- Tool results are injected as `<tool_result name=”…”>` blocks in a `role: user` message, compatible with models that follow the conversation format but not the function-calling schema

#### Core — Shared Project Routing Helper (PI-1)
- `nexus/core/project.py` — `resolve_project_name(project, root, *, fallback_cwd)` and `resolve_workspace_root(workspace_root, project, project_meta)` extracted from duplicated CLI and server implementations
- CLI uses `fallback_cwd=True` (falls back to `Path.cwd().name`); server uses the default (returns `””` when nothing is specified)
- `resolve_workspace_root` back-fills a missing `workspace_root` from the project’s on-disk `project.json` metadata, so agent and plan requests from clients that omit it still get correct tool sandboxing
- Git repository root detection added as an intermediate fallback (between explicit root and cwd): if `root` resolves to a git repo, the repo’s top-level folder name is used

#### Web UI — Chat-First Navigation (WB-2)
- The **Chat / 对话** section is now the default landing page when the Web UI loads
- Sidebar reordered: 对话, Skills, 记忆, 项目 are primary navigation items; Launch, 后端配置, 服务, 状态 are grouped below a separator as admin items
- `DOMContentLoaded` now calls `renderWebSessionList()` and `loadChatSkills()` directly so the session list and skill selector are populated without requiring manual navigation

#### Web UI — Composer Controls Convergence (WB-5)
- The chat composer toolbar is now a clean two-row layout matching the VS Code extension firstscreen
- **Primary row** (always visible): mode switcher (Chat / Agent / Plan), model selector, ⚙ gear button, send button
- **Secondary panel** (collapsed by default, toggled by ⚙): project selector, add-directory button, RAG toggle, Memory toggle, Skill selector, refresh-models button, clear-conversation button
- The gear button highlights in blue when the secondary panel is open, providing clear affordance

#### Release — VSIX Packaging + Smoke-Test Script (RL-4 / VS-8)
- `scripts/package-extension.sh` — fully automated VSIX build: resolves `baseContentUrl` from `package.json`, outputs to `dist/`, prints file size
- `--install` flag auto-installs the built VSIX into the running VS Code instance via the `code` CLI
- Prints a comprehensive smoke-test checklist covering: webview loading, workspace badge, composer send, activity strip, agent streaming, file changeset, approval card, and right-click context menu
- Extension PNG icon added (`media/nexus.png`) — VSIX packaging requires PNG; SVG is kept for sidebar
- Redundant `activationEvents` entries removed from `package.json` (VS Code generates these automatically from contribution declarations)

#### Agent Runtime — Structured Task State and Audit Metadata (AG-1 / AG-4 / SEC-6 / SEC-7)
- Agent and Plan streams now emit structured `task_state` events (`pending`, `inspecting`, `planning`, `editing`, `waiting_approval`, `completed`, `cancelled`, `errored`) so Web UI and the VS Code extension share the same lifecycle language
- Tool calls and results now include lightweight `audit` payloads and `source_type` metadata; matching `audit_log` SSE events are emitted for structured troubleshooting
- Tool results injected back into the model are prefixed with source guardrails (“verified tool output”, “external content”) to reduce prompt-injection risk

#### Agent Runtime — Task Cancellation (AG-5)
- `/v1/nexus/cancel` propagates into approval waits and tool execution rather than only stopping the client-side stream
- `run_command` is executed through an async subprocess path that can be terminated when a task is cancelled
- Agent loops check cancellation before LLM calls, during approval gates, and before finishing summaries

#### VS Code Extension — Tool Approval UI (SEC-5)
- Agent mode pauses on `run_command`, `write_file`, and `str_replace` and surfaces an **Allow / Deny** card in the activity strip
- Approval decisions are POSTed to `/v1/nexus/approve`; the task resumes from the same step rather than forcing a full retry
- Approval waits honor task cancellation and a 60-second timeout

#### VS Code Extension — Task-Start Git Rollback (ED-5)
- Git HEAD SHA is captured at task start and included in the `done` SSE event
- `Reject` / `Reject all` restores tracked files from the captured SHA and deletes newly created files

#### VS Code Extension — Unified Changeset Panel (VS-9 / ED-4)
- A session-level changeset panel above the composer accumulates all `file_change` events across the entire task session
- **Accept all** dismisses the panel; **Revert all** runs `git checkout <sha> -- path` for every changed file
- Per-file rows show filename, path, `+N / -N` stat, an inline diff button, and an individual revert button

#### Web UI — Activity Strip (AG-2 / WB-1)
- Bottom-anchored animated activity bar shows “Thinking…”, “Working · tool name”, and tool activity during streaming; hidden on completion — matches the VS Code extension’s Noodling bar

### Changed
- Web UI `#sec-chat` is now the default active section (replaces `#sec-launch`)
- Composer toolbar reduced from 8 visible controls to 4 (primary row); remaining controls moved to the collapsible secondary panel
- Extension `package.json`: icon changed from `media/nexus.svg` to `media/nexus.png`

---

## [0.5.3] — 2026-04-21

### Added

#### Security — Tiered Command Whitelist (SEC-1)
- `nexus/mcp/tools/terminal.py` rewritten with a 3-tier permission model:
  - **Read tier** (default): `ls`, `cat`, `grep`, `git` (read-only subcommands), `find`, `stat`, `diff`, `jq`, etc.
  - **Build tier** (requires `tools.terminal_allow_build`): `python`, `node`, `npm`, `cargo`, `make`, `pytest`, etc.
  - **Exec tier** (requires `tools.terminal_allow_all`): everything else (`curl`, `wget`, `rm`, `ssh`, etc.)
- `_classify(cmd)` returns `'read'`, `'build'`, or `'exec'`; git write subcommands (`commit`, `push`, `reset`…) are classified as exec regardless
- The agent's `run_command` now uses `_classify` directly; clear error messages tell users which config flag to enable

#### Security — Path Sandbox (SEC-2)
- `resolve_path` in `execute_tool` now enforces workspace sandbox: any path that resolves outside `workspace_root` raises `PermissionError` before the tool runs
- Prevents path-traversal attacks (`../../etc/passwd`) at the system layer, independent of model behaviour

#### Security — SSRF Filter (SEC-3)
- `_check_ssrf(url)` blocks requests to private/loopback addresses (`127.x`, `192.168.x`, `10.x`, `169.254.x`, `::1`) and private hostnames (`localhost`, `*.local`, `*.internal`)
- Applied to `fetch_url` before the HTTP request is made

#### Agent — Streaming LLM Calls (AG-10)
- Agent loop now uses `stream: True` for all LLM requests; tokens stream to the client immediately instead of waiting for the full response
- Text tokens are emitted as `text` SSE events in real time; thinking/reasoning tokens as `thinking` events; tool call arguments accumulate across chunks and are dispatched when the stream finishes

#### Agent — Language-Aware System Prompt (AG-11)
- `_detect_language(text)` heuristic: if > 10 % of characters are CJK, the system prompt switches to Chinese
- Chinese users get a fully Chinese system prompt (workspace root, preflight instructions, guardrails) — improves instruction-following on Qwen and other Chinese-tuned models

#### Agent / Edit Tools — `write_file` + `str_replace` (ED-1)
- `write_file(path, content)`: writes the full file, creates parent directories if needed, returns a unified diff of the change as a structured JSON result
- `str_replace(path, old_str, new_str)`: replaces an exact occurrence (errors if not found or not unique), returns unified diff
- Both tools emit a `file_change` SSE event `{path, diff, status}` so frontends can render a structured review card

#### VS Code Extension — Diff Review Card (ED-3)
- `file_change` SSE events are captured in `assistant.fileChanges` and rendered as a collapsible **"N files changed"** card instead of legacy snippet code actions
- Each row shows filename, full path, `+N / -N` stat, and a **diff** button that opens the diff side-by-side in VS Code using `showTextDocument` with `language: 'diff'`
- `data-message-index` attribute added to assistant message wrappers so click handlers can resolve the correct `fileChanges` array

### Changed

- Product plan fully rewritten: WS7 (security) and WS8 (edit chain) added; all tasks tagged with emoji status; milestone table updated; execution order reflects M2 (security) → M3 (agent + edit) priority

---

## [0.5.2] — 2026-04-21

### Added

#### Agent Backend — Parallel Tool Execution
- All tool calls in a single LLM round are now executed concurrently via `asyncio.gather` — if the model calls `read_file` and `git_status` together, both run at the same time rather than sequentially
- `tool_call` SSE events are still emitted immediately for each tool so the UI shows all cards at once; `tool_result` events follow as each completes

#### Agent Backend — Context Auto-Compaction
- `_compact_working_messages()`: when accumulated message content exceeds 80 k characters, middle tool-exchange messages are summarised into a compact system note, keeping the system prompt + first user message + last 6 messages intact
- Prevents context-window overflow on long agent runs without losing the essential trajectory of what was done

#### Agent Backend — Full Plan Step Context
- Each plan step now receives the full `accumulated_context` from all previous steps (not just the last 3), with a 6 000-character cap that keeps the first step result (earliest verified facts) plus the two most recent results
- Prevents later steps from losing key facts discovered early in a long plan

#### Agent Backend — Thinking / Reasoning Emission
- `reasoning_content` from models that support it (e.g. Qwen-R1 series) is now emitted as a structured `thinking` SSE event before the tool loop begins, so frontends can render it as a distinct thought block

#### Web UI — Collapsible Thought Block
- Agent and Plan mode now handle `thinking` SSE events: reasoning text streams live into the think-body area during generation
- After `stopThinking()`, if reasoning content was captured, the think-box converts to a collapsible disclosure panel (`.think-box.disc`) — clicking the header toggles the full thought text; default state is collapsed
- A `›` arrow indicator rotates 90° when the block is expanded

### Changed

- Product plan updated: AG-6 through AG-9 added for ReAct improvements; WS7 security guardrail work-stream added with SEC-1 through SEC-7

---

## [0.5.1] — 2026-04-20

### Added

#### VS Code Extension — Editor Code Actions
- Right-click context menu on selections: **Ask About Selection**, **Explain Selection**, **Refactor Selection**, **Fix Selection** — each opens the sidebar and pre-fills a prompt with the selected code
- `vscode.languages.registerCodeActionsProvider` for diagnostics: errors and warnings in the Problems panel now offer **Fix with Nexus** and **Explain with Nexus** quick-fix actions
- `sendSelectionPrompt(prefix)` and `sendDiagnosticPrompt(prefix, diagnostic)` helpers route context-enriched prompts directly into the active session
- Six new commands registered in `package.json`: `nexus.askSelection`, `nexus.explainSelection`, `nexus.refactorSelection`, `nexus.fixSelection`, `nexus.fixDiagnostic`, `nexus.explainDiagnostic`
- Editor context menu (`editor/context`) entries for the four selection commands; `editor/title/context` entry for Ask

#### VS Code Extension — Smart Workspace Detection
- `getCurrentWorkspace()`: resolves the correct workspace folder by preferring the folder containing the currently active editor file, falling back to the first workspace folder — eliminates wrong-project answers when multiple folders are open
- `vscode.workspace.onDidChangeWorkspaceFolders` listener keeps workspace resolution current when folders are added or removed

#### Agent Backend — Structured Repository Inspection
- `_repository_snapshot(root, max_depth)`: returns a structured fact payload — `workspace_root`, `project_name`, `top_level_entries`, `verified_tree`, `git` (branch, uncommitted changes), and `doc_summary` (README title, latest CHANGELOG version)
- `_build_verified_tree` / `_render_verified_tree`: filesystem-verified directory tree at configurable depth, capped at 18 entries per level with a truncation note, rendered as ASCII tree
- `_extract_doc_summary`: reads README/CHANGELOG title and latest version without assuming file content is accurate
- `_repository_guardrails(snapshot)`: formats verified facts as a structured system block injected before agent synthesis, with explicit rules forbidding freeform directory fabrication
- Repository-level questions (structure, architecture, file overview) now trigger preflight inspection and ground the answer in verified facts only

#### Agent Backend — Index Health API
- `GET /v1/projects/health?project=<name>` — returns `indexed`, `indexed_files`, `vector_nodes`, `manifest_age_seconds`, `stale`, `empty`, `last_indexed_at`, `workspace_root`
- Stale detection: manifest age > 24 h or source file count changed since last build
- Empty detection: `indexed_files == 0` or `vector_nodes == 0`
- VS Code extension polls this endpoint on panel load and displays `未索引 / 空索引 / 需刷新 / 健康` state in the workspace indicator

### Fixed

#### Agent Backend
- `inspect_repository` tool now uses `_repository_snapshot` rather than a freeform subprocess listing — directory trees in answers come only from verified filesystem reads

---

## [0.5.0] — 2026-04-20

### Added

#### VS Code Extension — Session History
- Persistent conversation history stored in `context.globalState`, keyed per workspace path (up to 50 sessions)
- History panel: full-screen overlay triggered by the new clock icon button in the topbar; lists sessions with auto-generated titles, relative timestamps, and mode labels
- New conversation button (pencil icon) in topbar and inside the history panel
- Sessions auto-titled from the first user message (48 chars); auto-saved after each completed AI response
- Switching sessions restores full message history and mode; deleting removes from storage and updates the list

#### VS Code Extension — Markdown & Syntax Highlighting
- Full Markdown rendering: headings (h1–h3), horizontal rules, blockquotes, ordered/unordered lists, bold/italic/inline-code, links, fenced code blocks
- Custom character-by-character syntax highlighter for JS/TS/JSX/TSX/Python/Go/Rust/Shell — no external dependencies, CSP-safe
- Code blocks have a language label and a copy button (via an in-memory registry, avoids large data attributes)
- Streaming cursor (`▋`) animates while the assistant is responding, removed on completion

#### VS Code Extension — Tool Call Cards
- Agent and Plan mode responses now render tool calls as expandable cards showing: status dot, tool icon (per tool type), tool name, execution duration, and collapsible output
- Running tools shown with a pulsing "working" card; completed pairs (call + result) shown as done cards

#### VS Code Extension — File Attachment
- `+` menu: **Current file**, **Selection**, **Diagnostics** (context chips) plus **Attach text file…** and **Attach image…** (vision)
- Text files inserted as fenced code blocks in the composer; images encoded as base64 and sent as vision content parts
- Context chips in the mode row show active context; clicking a chip toggles it on/off (strikethrough when disabled)

#### Web UI — Session History
- Persistent sessions stored in `localStorage` (`nexus_sessions`, up to 50 entries) with title, messages, timestamp, and mode
- Sessions sidebar (220 px) docked to the left of the chat area; shows session list with relative timestamps
- "New" button creates a new session (auto-saves the current one first); clicking a session restores full history
- Auto-save triggered after each completed Chat, Agent, Plan, and Skill response
- `clearChat()` is now an alias for `newSession()` — clearing also saves before resetting

### Changed

#### VS Code Extension
- **Workspace routing**: `workspace_root` (the VS Code workspace folder path) is now passed in every agent/plan API request; all file reads, directory listings, and git commands default to this path as `cwd`, so agents operate on the correct project
- **Editor context filter**: `buildMessagesWithContext` now injects `## Workspace\nRoot: <path>` as the first system context block; active-editor file/snippet/diagnostics are only injected when the file belongs to the current workspace — files from other projects are silently skipped
- **Project binding**: agent / plan requests now send both `project` and `workspace_root`, and the extension shows the resolved workspace root/source in the header for easier debugging
- Default mode changed from `chat` to `agent` (fixed in both `extension.js` fallback and `package.json` schema default)
- Context meter (token usage ring) moved to front of the right toolbar; hover tooltip now binds to the outer wrapper div to avoid flickering
- Composer outer padding reduced for a more compact layout
- REASONING preset now sends `{ temperature: 0.6, max_tokens: 16384 }` instead of the previously no-op `thinking: true`

#### Agent Backend (`nexus/api/agent.py`, `nexus/api/server.py`)
- `execute_tool` accepts `workspace_root`; relative paths in `read_file` and `list_directory` are resolved against it; `run_command`, `git_status`, `git_log`, `git_diff` default `cwd` to `workspace_root`
- Agent system prompt includes the workspace root when provided
- `plan_stream` accepts and threads `workspace_root` through to each step's `agent_stream` call
- `/v1/nexus/agent` and `/v1/nexus/plan` endpoints extract `workspace_root` from the request body
- Repository-level questions now run a verified `inspect_repository` preflight before summarising structure
- Indexed code search no longer silently falls back to the `default` namespace; agent / plan tool calls now bind to the active project

### Fixed

#### Agent Backend
- Fixed bad import: `list_directory` tool was incorrectly importing `_get_sqlite` from `nexus.mcp.tools.terminal`; the function lives in `nexus.mcp.tools.sql` and `list_directory` does not need it — import removed
- Fixed mixed-project answers caused by using the current workspace filesystem together with the old `default` semantic index
- `/v1/index` now validates the requested root directory before building an index, preventing empty `0 files / 0 nodes` project shells from being created accidentally

#### VS Code Extension
- Stale "Working for Ns" loop: when the extension reconnects (sends `state` message), any assistant message with `startedAt` but no `finishedAt` is now marked finished with `canRetry = true`, clearing the stuck interval
- Context chip click no longer accidentally dismisses the chip — the dismiss check now targets only `[data-del]` buttons

#### Project / Index Management
- Project listings no longer inject a permanent `default` namespace into the UI/API
- Status and project management endpoints no longer materialise empty project contexts just by being viewed
- CLI / Web UI indexing now derive the project name from the workspace root when one is not explicitly provided

---

## [0.4.0] — 2026-04-19

### Changed

#### CLI (`nexus/cli.py`, `nexus/terminal/chat.py`)
- `nexus` now opens the terminal chat REPL by default; `nexus chat` remains available as an explicit alias
- Startup flow can prompt for model selection before opening the chat session or launching external agents
- Terminal chat help and tool output were tightened up for more compact agent / plan mode rendering

#### Service orchestration
- `nexus` chat sessions now auto-start companion REST API and MCP HTTP services in the background
- `nexus ui` keeps the FastAPI app as the built-in REST API and auto-starts MCP on page load
- API/UI/MCP startup now falls back to the next available port when the preferred port is already in use

#### Web UI (`nexus/ui/web.py`)
- Agent / Plan mode conversation rendering now uses a denser Codex-style timeline instead of verbose tool-method blocks
- Thinking sections show elapsed time, concise step summaries, collapsible per-step details, and final step durations
- Assistant responses can now render a compact Git worktree summary card with changed files and `+/-` counts
- Service dashboard reflects the real built-in API instance and updates MCP URLs after auto-start / port fallback

#### VS Code Extension (`vscode-extension/`)
- Added a runnable VS Code sidebar extension scaffold for in-editor `Chat`, `Agent`, and `Plan` workflows
- Extension now supports active editor context, selection, diagnostics injection, and workspace indexing
- Sidebar composer was redesigned into a compact Codex / Claude-style layout with integrated toolbar controls
- Agent / Plan responses now render a denser task timeline with compact step logs and reduced whitespace
- Actionable fenced code blocks are grouped into a lighter `Code actions` disclosure instead of always expanding into large cards
- Patch preview supports dry-run summaries, side-by-side diffs, and applying unified diffs back into the workspace

#### API / Agent streams (`nexus/api/agent.py`)
- Tool call SSE events now include human-readable summaries and per-tool execution duration
- Plan mode step events now include start timing and per-step duration for richer UI/CLI progress displays

### Documentation
- Synced CLI, API, architecture, and README docs with the current implementation
- Updated English and Chinese version notes for the new default CLI and service behavior

---

## [0.3.0] — 2026-04-19

### Added

#### Web UI (`nexus/ui/web.py`)
- Full browser-based management panel at `http://localhost:8000/ui`
- **Chat page** — RAG + memory augmented chat with streaming; mode selector (Chat / Agent / Plan); skill selector; project selector with empty placeholder; model selector on right toolbar
- **Directory browser** — clickable filesystem picker for adding project roots; background silent incremental indexing fires on every chat message
- **Projects page** — list all projects with last-updated timestamp; add/delete projects via UI
- **Memory page** — browse, search, add, and delete persistent memories
- **Skills page** — browse and test all available skills

#### Skills System (`nexus/skills/`)
- File-based skill registry: YAML/Markdown frontmatter definitions with `slug`, `name`, `category`, `description`, `persona`, `tags`, `expose`
- Built-in skill library: engineering (code-review, debug, refactor, explain, security-review, performance), architect (design-review, ADR, api-design), product (PRD, user-story), QA (test-plan, test-case, bug-report), personas (engineer, architect, product, QA)
- `SkillRunner` — renders skill prompt template, calls LLM, returns result
- API: `GET /v1/skills`, `POST /v1/skills/{category}/{name}/run`

#### Memory Manager (`nexus/memory/`)
- Persistent JSON-backed memory store with semantic recall via embedding similarity
- Types: fact, preference, context, goal, relationship
- API: `GET /v1/memory`, `POST /v1/memory`, `DELETE /v1/memory/{id}`

#### Agent & Plan Modes (`nexus/api/agent.py`)
- `agent_stream()` — autonomous agentic loop: LLM calls tools until task is complete (max 12 iterations); streams SSE events (`tool_call`, `tool_result`, `text`, `done`, `error`)
- `plan_stream()` — generates numbered plan first, then executes each step as its own agent loop with context accumulation; streams `plan`, `step_start`, `step_done` events
- 12 built-in tools: `search_code`, `read_file`, `list_directory`, `run_command`, `git_status`, `git_log`, `git_diff`, `web_search`, `fetch_url`, `remember`, `recall`, `sql_query`
- API: `POST /v1/nexus/agent`, `POST /v1/nexus/plan`

#### Terminal Chat CLI (`nexus chat`)
- Interactive Rich-based REPL in the terminal — similar to Claude Code / OpenCode
- Slash commands: `/mode chat|agent|plan`, `/project`, `/model`, `/tools`, `/clear`, `/help`, `/exit`
- Streams chat, agent tool calls, and plan step progress directly in the terminal

#### New MCP Tools
- **Git** (`nexus/mcp/tools/git.py`): `git_status`, `git_log`, `git_diff`, `git_blame`, `git_branches`, `git_show`
- **Terminal** (`nexus/mcp/tools/terminal.py`): `run_command` (safe-mode whitelist), `list_directory`
- **Web** (`nexus/mcp/tools/web.py`): `web_search` (DuckDuckGo, no API key), `fetch_url`, `search_docs`
- **SQL** (`nexus/mcp/tools/sql.py`): `sql_query`, `sql_schema` — supports SQLite, PostgreSQL, MySQL

#### Other
- `GET /v1/status/{project}` now returns `last_updated` timestamp
- `DELETE /v1/projects/{name}` — delete a project and evict from runtime cache
- `POST /v1/nexus/chat` — RAG + memory augmented chat endpoint (streaming SSE)
- Anthropic Messages API proxy (`nexus/api/anthropic_proxy.py`) for `nexus launch claude`
- `ToolsConfig` in `NexusConfig` — `terminal_allow_all` flag for safe-mode override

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
