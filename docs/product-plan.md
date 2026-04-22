# Nexus Productization Plan 

This document tracks the system-level roadmap for turning Nexus from a capable prototype into a stable, product-grade local coding assistant platform.

It covers backend grounding, project/index routing, Web UI polish, VS Code extension maturation, and release-readiness work. The plan is intentionally opinionated and should be treated as the canonical local planning sheet for ongoing product work.

## North Star

Nexus should feel like a trustworthy local coding agent that:

- Binds reliably to the active project and never silently answers from the wrong repository
- Shows just enough process transparency to build confidence without exposing internal implementation noise
- Can read, plan, edit, diff, and apply code changes through a coherent workflow
- Works consistently across terminal, Web UI, and VS Code extension surfaces
- Feels productized rather than experimental

## Product Principles

1. Project identity must be correct by default.
2. Verified facts must be separated from model inference.
3. The UI should optimize for task completion, not system introspection.
4. Editing workflows should be diff-first, reversible, and reviewable.
5. Advanced controls should exist, but live behind progressive disclosure.
6. The same mental model should hold across CLI, Web UI, and VS Code.

## Current Assessment

### What is already strong

- Local-first architecture with RAG, MCP, REST API, Web UI, terminal chat, and VS Code extension
- Explicit `project + workspace_root` routing for agentic requests
- Patch preview and apply flow in the VS Code extension
- Session history, active editor context, diagnostics injection, and workspace-aware Git snapshots
- Thought process and task queue rendering are moving closer to modern coding-agent UX

### What is still holding the product back

- Too many internal concepts are surfaced directly in the UI
- Some grounding flows are still prompt-driven when they should be policy-driven
- IDE integration is still Webview-centric rather than editor-centric
- Visual design is improving, but not yet governed by a unified interaction system
- Error recovery, acceptance flows, and release-quality validation are not yet mature enough

## Gap Analysis Against Claude / Codex

### Functional gaps

| Area | Nexus today | Claude / Codex style target | Gap |
|---|---|---|---|
| Project grounding | Improved, but still relies on prompt guidance in places | Hard guarantees around active workspace identity | Need stronger backend guardrails and structured inspection |
| IDE integration | Strong sidebar, moderate editor integration | Deep editor-native actions and patch workflows | Need context menus, quick fixes, inline entry points |
| Task model | Message-centric | Task-centric with clearer lifecycle | Need explicit task objects and resumable task flows |
| Permissions | Exposed as coarse dropdowns | Contextual, confidence-building approvals | Need per-action approval UX and clearer risk language |
| Code application | Message-driven actions + patch preview | Diff-first editing with accept/reject semantics | Need tighter review loops and less snippet-centric UI |
| Recovery | Mostly error message based | Guided recovery with recommended next action | Need user-facing remediation states |

### UX / visual gaps

| Area | Current Nexus behavior | Product-grade target |
|---|---|---|
| Top bar | Still carries debug-like workspace metadata | Lightweight identity bar with optional debug layer |
| Thinking state | Better than before, but still slightly implementation-flavored | Clean state indicator with compact activity summary |
| Composer | Powerful but somewhat dense | Minimal, integrated composer with fewer high-frequency choices |
| Settings | Modal holds both user settings and operational tools | Clear separation between preferences, project tools, and maintenance actions |
| Code actions | Improved, but still visibly custom | Subtle editor-native apply/review flow |
| Plan rendering | Useful and compact | Needs more polished hierarchy and motion cues |

## Workstreams

## WS1. Backend Grounding and Fact Safety

### Goal

Make repository-level answers trustworthy by construction, not only by prompt wording.

### Problems to solve

- Model can still blend verified filesystem facts with inferred structure
- Repository inspection is not yet a first-class structured capability
- Final summaries do not always distinguish observed facts from inferred conclusions

### Deliverables

- Structured repository inspection result schema
- Strong preflight for project-structure / changelog / architecture questions
- Verified-facts-only mode for repository tree rendering
- Clear distinction between:
  - Verified workspace facts
  - README / CHANGELOG claims
  - Model inference

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| BG-1 | Add structured `inspect_repository` output with root, project name, top-level tree, key docs, git metadata | P0 | Done | Agent consumes verified repo snapshot rather than freeform file guesses |
| BG-2 | Force preflight for repo-level prompts in `agent` and `plan` | P0 | Done | Project overview questions always inspect root + docs before synthesis |
| BG-3 | Add final-answer grounding rules in backend synthesis step | P0 | In progress | Directory trees only come from inspected tree payloads |
| BG-4 | Tag answer sections as `verified`, `documented`, `inferred` when confidence differs | P1 | Planned | Mixed-confidence answers become explicit and reviewable |
| BG-5 | Add regression cases for wrong-project and fabricated-tree failures | P0 | In progress | Test suite reproduces and guards current failure modes |

## WS2. Project and Index Routing Reliability

### Goal

Ensure search, context, and tool execution always bind to the active project without fallback ambiguity.

### Problems to solve

- Empty/failed index creation must not leave misleading project shells
- Routing should never silently fall back to a stale namespace
- Extension, Web UI, CLI, and backend should share the same project-resolution rules

### Deliverables

- Single canonical project-resolution policy
- No implicit `default` namespace behavior
- Strong validation on index creation and index status
- Better UX when project is unindexed or index is stale

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| PI-1 | Consolidate project resolution into shared helper logic across surfaces | P0 | Done | Shared helper in `nexus/core/project.py` now drives CLI/server project resolution |
| PI-2 | Detect stale or empty indexes and surface actionable warnings | P0 | Done | Users see “index missing / stale / empty” instead of wrong answers |
| PI-3 | Add index health endpoint with file count, node count, manifest age, last rebuild | P1 | Done | Frontends can render project health state |
| PI-4 | Add automatic re-index recommendations after repo changes | P1 | Planned | Agent can recommend or trigger safe re-index flow |
| PI-5 | Add tests for multi-workspace, nested git repo, and invalid-root cases | P0 | In progress | Routing failures are caught before release |

## WS3. Agent Experience Model

### Goal

Turn agent mode from “tool traces plus answer” into a trustworthy task workflow.

### Problems to solve

- Tool events can still feel too implementation-level
- Thinking is visible, but not yet consistently product-grade
- Task lifecycle is not yet explicit enough

### Deliverables

- Unified task state model
- Cleaner thought / work / completion states
- Structured activity summaries instead of raw tool enumerations
- Better transitions between thinking, acting, editing, and done

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| AG-1 | Introduce task object model: pending, inspecting, planning, editing, completed, errored | P1 | Done | All surfaces render the same task lifecycle |
| AG-2 | Replace raw event traces with compact action summaries by default | P0 | In progress | Users see concise process information, not debug cards |
| AG-3 | Keep detailed traces behind disclosure / debug mode | P1 | Planned | Power users retain observability without cluttering primary UX |
| AG-4 | Add structured “what I’m doing now” summaries from backend events | P1 | Done | Frontends do not need to infer semantic status from low-level tool names |
| AG-5 | Add cancellation / resume / retry semantics around task lifecycle | P1 | In progress | Long-running tasks become manageable and predictable |

## WS4. VS Code Extension Productization

### Goal

Move the extension from a powerful sidebar prototype to a credible IDE-native coding assistant.

### Problems to solve

- UX is still centered on the Webview rather than the editor
- Too many high-frequency controls are visible at once
- Native VS Code affordances are underused

### Deliverables

- Simplified composer and control surface
- Editor-native entry points
- Better patch review and apply model
- More mature session and project management

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| VS-1 | Reduce composer controls to mode, model, send/stop, lightweight context indicator | P0 | In progress | Primary composer reads as a product, not a control panel |
| VS-2 | Move advanced reasoning / permissions into settings or secondary menus | P0 | Done | Default surface feels simpler without losing power |
| VS-3 | Add editor context menu actions: Ask, Explain, Refactor, Fix with Nexus | P0 | Done | Core workflows can start from code, not only the sidebar |
| VS-4 | Add diagnostic quick-fix integration | P1 | Done | Errors can be fixed from Problems/Code Action surfaces |
| VS-5 | Promote diff-first apply workflow; demote snippet-level actions | P0 | In progress | Code application feels closer to Claude/Codex review flows |
| VS-6 | Replace visible workspace debug line with a product view + optional debug overlay | P1 | Done | Top bar becomes lighter while preserving troubleshooting access |
| VS-7 | Improve session history: grouping, search, pinning, workspace metadata | P2 | Planned | History scales beyond simple chronological list |
| VS-8 | Add extension-side validation and smoke tests | P1 | Done | VSIX packaging script includes repeatable smoke checklist |

## WS5. Web UI Alignment

### Goal

Keep Web UI and VS Code consistent enough that users do not feel like they are learning two different products.

### Problems to solve

- Interaction language differs between surfaces
- Thinking/task styling still varies
- Service, project, and conversation operations are mixed together

### Deliverables

- Shared interaction vocabulary
- Similar thought process rendering
- Better separation of admin tools vs day-to-day usage

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| WB-1 | Align thinking states and activity summaries with extension | P0 | In progress | Web UI and extension use the same process language |
| WB-2 | Separate admin panels from conversation-first views | P1 | Done | Web UI now lands in chat-first mode and pushes admin controls behind secondary navigation |
| WB-3 | Improve project/index health surfaces with actionable states | P1 | Planned | Index failures become obvious and recoverable |
| WB-4 | Bring patch/apply/review affordances closer to extension semantics | P2 | In progress | Cross-surface code editing feels coherent |

## WS6. Release Quality and Observability

### Goal

Make the product shippable and maintainable, not just demoable.

### Problems to solve

- There is not yet a comprehensive acceptance checklist
- Regression coverage is still thin for product-level workflows
- Debug visibility is present, but not organized

### Deliverables

- Product acceptance checklist
- Extension and backend regression suite
- Structured issue taxonomy
- Release checklist for versioning, docs, packaging, and smoke validation

### Tasks

| ID | Task | Priority | Status | Exit criteria |
|---|---|---|---|---|
| RL-1 | Create product acceptance matrix for CLI, Web UI, extension, MCP, API | P0 | Done | Every release candidate runs through the same checklist |
| RL-2 | Add regression tests for routing, index health, diff apply, session restore | P0 | In progress | Current critical failures become test-covered |
| RL-3 | Add structured debug logging modes for project routing and tool execution | P1 | In progress | Troubleshooting no longer requires ad hoc UI instrumentation |
| RL-4 | Add packaging checklist for VSIX build, install, and smoke verification | P1 | Done | `scripts/package-extension.sh` provides packaging/install flow and smoke checklist |
| RL-5 | Add issue labels / docs for “grounding”, “routing”, “UX”, “editor integration”, “release” | P2 | Planned | Ongoing work stays organized |

## Milestones

| Milestone | Scope | Target outcome |
|---|---|---|
| M1. Trustworthy Grounding | WS1 + WS2 P0 tasks | No silent fallback, no fabricated repo trees, clear index health |
| M2. Product-Grade Agent UX | WS3 + WS4 P0 tasks | Cleaner thinking model, simpler composer, stronger diff-first editing |
| M3. Cross-Surface Consistency | WS5 P0/P1 tasks | Web UI and extension share process language and project semantics |
| M4. Release Readiness | WS6 + remaining P1 tasks | Stable acceptance checklist, smoke tests, repeatable release process |

## Current P0 Snapshot

### Completed

- Backend repository inspection now uses structured repository snapshots with forced preflight for repo-level prompts.
- Extension and backend now bind `project + workspace_root` explicitly, without unsafe `default` fallback routing.
- Index health is visible through `not indexed / empty / stale / healthy` states.
- The VS Code composer is materially simpler, with reasoning and permissions moved into settings.
- The extension now supports editor context-menu actions and diagnostic quick-fix entry points.
- Task-state events now drive shared lifecycle language across backend, extension, and Web UI.
- Debug information now lives behind an optional overlay, rather than occupying the primary product surface.
- Tool results now carry source-type tagging and audit metadata; Web UI now renders file-change reviews in the same `Review changes` vocabulary as the extension.

### In Progress

- Final-answer grounding still needs stronger separation between verified facts, documented claims, and inference.
- Diff-first editing is materially improved, and review surfaces are converging on a unified `Review changes` model, but final polish remains.
- Web UI now tracks extension-side process language more closely, but admin/conversation separation still needs more work.
- Approval UI, server-side cancellation, and task-start rollback are now wired through the stack and need end-to-end validation.

### Recommended Next Steps

1. Run an end-to-end acceptance pass covering approval prompts, server-side cancellation, and rollback-to-task-start behavior.
2. Finish the last UX pass on the unified `Review changes` model across Web UI and extension.
3. Add more regression coverage for wrong-project routing, empty indexes, diagnostic flows, and edit application.

## P0 Implementation Blueprint

This section turns the roadmap into an implementation-oriented plan by defining:

- which files are likely to change
- which interfaces and state shapes should be added
- how backend and frontend responsibilities line up
- what acceptance criteria and risks exist for each P0 item

### P0-A. Backend Grounding and Repository Inspection

#### Goal

Ensure repository-level prompts depend on structured inspection results rather than freeform model synthesis.

#### Files involved

- [nexus/api/agent.py](/Users/aistation/AI/workspace/nexus/nexus/api/agent.py)
- [nexus/api/server.py](/Users/aistation/AI/workspace/nexus/nexus/api/server.py)
- [tests](/Users/aistation/AI/workspace/nexus/tests)

#### Capabilities to add

| Capability | Purpose |
|---|---|
| `inspect_repository` | Returns structured repository facts rather than prose |
| `repo_question_detected` | Detects project-level prompts and triggers preflight |
| `verified_tree` | Depth-limited tree derived only from the real filesystem |
| `doc_snapshot` | Structured README / CHANGELOG summary |
| `fact_guardrails` | Prevents final answers from inventing unverified structure |

#### Suggested result shape

```json
{
  "workspace_root": "/abs/path",
  "project_name": "localrag",
  "readme_exists": true,
  "changelog_exists": true,
  "top_level_entries": ["app", "config", "docs", "knowledge", "README.md"],
  "verified_tree": [
    {"path": "app", "type": "dir", "children": [...]},
    {"path": "README.md", "type": "file"}
  ],
  "git": {
    "is_repo": true,
    "branch": "main",
    "has_uncommitted_changes": false
  },
  "doc_summary": {
    "readme_title": "LocalRAG",
    "changelog_latest_version": "0.5.0"
  }
}
```

#### Implementation steps

1. Detect repository-level prompts in `agent.py`.
2. Run `inspect_repository` before the normal tool loop for those prompts.
3. Inject the inspection result as structured context rather than a natural-language paragraph.
4. Only allow directory-tree output when sourced from `verified_tree`.
5. If workspace folder name and README product name differ, report both explicitly.

#### Acceptance criteria

- Asking the same workspace 10 times in a row keeps project identity stable.
- Directory-tree output never contains nonexistent children.
- If README naming differs from workspace naming, both are reported without overwriting one another.

#### Risks

- Inspection payload may grow too large and increase token usage.
- A shallow verified tree may reduce usefulness on larger repositories.
- Over-eager preflight could increase latency for unrelated prompts.

### P0-B. Project and Index Health Model

#### Goal

Turn index availability, emptiness, and staleness into explicit system state.

#### Files involved

- [nexus/api/server.py](/Users/aistation/AI/workspace/nexus/nexus/api/server.py)
- [nexus/ui/web.py](/Users/aistation/AI/workspace/nexus/nexus/ui/web.py)
- [nexus/cli.py](/Users/aistation/AI/workspace/nexus/nexus/cli.py)
- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)

#### Suggested endpoint

`GET /v1/projects/health?project=<name>`

Suggested payload:

```json
{
  "project": "localrag",
  "indexed": true,
  "indexed_files": 41,
  "vector_nodes": 8802,
  "manifest_age_seconds": 320,
  "workspace_root": "/abs/path",
  "stale": false,
  "empty": false,
  "last_indexed_at": "2026-04-21T10:20:00Z"
}
```

#### Frontend states

| State | Suggested copy | Primary action |
|---|---|---|
| Unindexed | `This workspace is not indexed yet` | `Index now` |
| Empty index | `Index exists but contains no files` | `Rebuild index` |
| Stale index | `Index may be stale after recent repo changes` | `Refresh index` |
| Healthy | `Indexed · 41 files · 8802 nodes` | No blocking action |

#### Acceptance criteria

- Web UI and VS Code extension both surface project index health clearly.
- Empty indexes are never treated as healthy projects.
- Agent / Plan show proper recovery guidance when the active project is unindexed.

### P0-C. VS Code Primary Experience Convergence

#### Goal

Make the extension feel closer to Claude/Codex-grade product UI and less like a control-heavy Webview.

#### Files involved

- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)
- [vscode-extension/media/styles.css](/Users/aistation/AI/workspace/nexus/vscode-extension/media/styles.css)
- [vscode-extension/package.json](/Users/aistation/AI/workspace/nexus/vscode-extension/package.json)

#### What should remain on the first screen

- Workspace identity
- Message stream
- Composer
- Mode
- Model
- Send / stop
- Lightweight context indicator

#### What should move out of the first screen

- Reasoning preset
- Permissions
- Refresh models
- Index workspace
- Refresh git
- RAG / Memory toggles
- Diagnostics / selection toggles

#### Target structure

| Region | Target state |
|---|---|
| Top bar | Title + current workspace + lightweight icon actions |
| Messages | Chat-first, compact thought process |
| Composer | Integrated input area with low-decision toolbar |
| Settings | True secondary surface |
| Debug | Hidden by default; optional when troubleshooting |

#### Concrete tasks

| ID | Action | Description |
|---|---|---|
| VS-P0-1 | Shrink primary composer controls | Keep only high-frequency decisions visible |
| VS-P0-2 | Hide or weaken debug root line | Product view first, diagnostics second |
| VS-P0-3 | Unify pill/dropdown/button sizing and style | Establish a stable control language |
| VS-P0-4 | Show only lightweight state and activity summary in the thinking area | No implementation-level tool cards |
| VS-P0-5 | Further reduce code-action visual weight | Ordinary code blocks should not interrupt reading |

#### Acceptance criteria

- First-time users can understand the sidebar without learning many controls.
- During agent runs, users mainly see “what is happening” rather than tool primitives.
- The layout feels like one product, not stacked feature modules.

### P0-D. Diff-First Editing Flow

#### Goal

Promote code modification from an answer-adjacent affordance into a first-class workflow.

#### Current issues

- Snippet-first behavior is still visible
- Apply actions are spread across message decorations
- “What will change” vs “what already changed” is not yet explicit enough

#### Target flow

1. User asks for a change
2. Agent prepares modifications
3. System produces patch / diff
4. User previews it
5. User accepts / rejects it
6. System applies and reports outcome

#### Files involved

- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)
- [vscode-extension/media/styles.css](/Users/aistation/AI/workspace/nexus/vscode-extension/media/styles.css)
- [nexus/api/agent.py](/Users/aistation/AI/workspace/nexus/nexus/api/agent.py)

#### Acceptance criteria

- Modification-heavy prompts default to patch / diff review instead of snippet cards.
- Informational code blocks do not automatically become editor actions.
- Patch preview covers the dominant change flows and remains safely cancellable.

### P0-E. Product Acceptance Matrix

#### Goal

Create a repeatable acceptance matrix early so UX progress does not outrun stability.

#### Acceptance dimensions

| Dimension | Core question |
|---|---|
| Project binding | Does the system always use the active workspace? |
| Index status | Are missing / empty / stale indexes surfaced correctly? |
| Chat | Does basic chat respond reliably with correct context? |
| Agent | Does agent mode inspect and reason within the correct project? |
| Plan | Are step queues and completion states stable? |
| Edit flow | Do patch preview / apply / open diff work correctly? |
| Sessions | Are new sessions, model switches, and restores stable? |
| Web UI | Does it agree with the extension on project semantics? |

#### Suggested minimum checklist

1. Open a new workspace and confirm project identity.
2. Ask a question before indexing and confirm the correct warning behavior.
3. Build the index and ask the same question again; verify the answer is based on the current repo.
4. Switch model and start a new session; confirm project identity does not drift.
5. Request a code change and confirm it enters patch preview before applying.
6. Re-run the same prompt in Web UI and confirm project semantics match the extension.

## File-Level Implementation Map

| Scope | Primary files |
|---|---|
| Backend agent / plan / grounding | `nexus/api/agent.py`, `nexus/api/server.py` |
| Index and project health | `nexus/api/server.py`, `nexus/cli.py`, `nexus/ui/web.py` |
| VS Code extension host | `vscode-extension/extension.js` |
| VS Code extension frontend | `vscode-extension/media/main.js`, `vscode-extension/media/styles.css` |
| Docs and release | `README.md`, `README.zh-CN.md`, `CHANGELOG.md`, `vscode-extension/README*.md` |

## Suggested Tracking Fields

If this plan later becomes a fuller engineering tracker, keep these fields consistently:

| Field | Use |
|---|---|
| `owner` | Task owner |
| `status` | planned / in_progress / blocked / done |
| `surface` | backend / web / vscode / cli / docs |
| `risk` | low / medium / high |
| `target_version` | Intended release version |
| `acceptance` | Acceptance summary |

## Recommended Execution Order

1. Finish grounding and routing hardening first.
2. Then simplify the extension composer and move advanced controls out of the primary path.
3. Then deepen editor-native actions and diff workflows.
4. Then align Web UI language and project/index health states.
5. Finally, lock release criteria and automation.

## Immediate Next Actions

| Order | Action | Why it matters |
|---|---|---|
| 1 | Finish backend structured repo inspection and verified synthesis | Prevents wrong-project / invented-tree failures |
| 2 | Add index health model and frontend warning states | Makes empty/stale index failures visible |
| 3 | Simplify VS Code primary composer controls | Reduces perceived complexity immediately |
| 4 | Replace snippet-heavy editing affordances with diff-first review flow | Moves closer to product-grade editing behavior |
| 5 | Add editor-native VS Code actions | Makes Nexus feel like an IDE assistant, not just a sidebar |
| 6 | Write and run product acceptance checklist for each milestone | Prevents regressions as UX evolves |

## Notes for Ongoing Maintenance

- Update task status in this file as work lands.
- Keep milestone changes synced with `CHANGELOG.md`.
- If a major direction changes, update this plan before implementation diverges.
- Use this file as the canonical source for roadmap discussions across backend, UI, and extension work.
