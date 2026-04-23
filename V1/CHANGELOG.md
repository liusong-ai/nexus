# V1 Changelog

All notable changes to the Nexus V1 project are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [1.0.0] - 2026-04-22

### Added

#### V1 Documentation Foundation
- Created a dedicated `V1/docs/` document set for the new TypeScript-first rewrite
- Added V1 background, product plan, design system, event protocol, task state, permission model, bootstrap/runtime, tool system, state store, services layer, terminal UI architecture, review model, plugin SDK, multi-agent orchestration, sandbox model, model routing, ADR index, and implementation roadmap documents
- Added a `V1/docs/README.md` index with reading order and implementation priority

#### V1 Project Structure
- Created the repository-root `V1/` workspace so the next-generation project can evolve independently from the current Python-based Nexus runtime
- Added an initial monorepo scaffold:
  - `V1/apps/cli`
  - `V1/packages/types`
  - `V1/packages/event-protocol`
  - `V1/packages/task-state`
  - `V1/packages/query-engine`
  - `V1/packages/tool-runtime`
  - `V1/packages/permission-pipeline`
  - `V1/packages/project-routing`
  - `V1/packages/review-model`
  - `V1/packages/services`
  - `V1/packages/design-system`
- Added root workspace files:
  - `V1/package.json`
  - `V1/tsconfig.base.json`
  - `V1/tsconfig.json`
  - `V1/.gitignore`

#### V1 Architecture Direction
- Formalized V1 as a new project rather than an in-place rewrite of the current Nexus codebase
- Established multi-agent collaboration powered by multiple local LLMs as a first-class V1 differentiator
- Defined V1 phase ordering so implementation starts from contracts and runtime layers before UI-heavy work

#### Phase 1 Contract Implementation
- Implemented first-pass TypeScript contracts for:
  - `types`
  - `event-protocol`
  - `task-state`
  - `permission-pipeline`
  - `review-model`
  - `project-routing`
  - `tool-runtime`
  - `model-routing`
- Added a typed `QueryEngine` execution contract and event emission skeleton

#### Phase 2 Runtime Skeleton
- Added `@nexus-v1/services` runtime contracts:
  - `ModelGateway`
  - `ProviderAdapter`
  - `RuntimeRegistry`
  - mock gateway factory
- Added runtime configuration structures and starter config files:
  - `RuntimeConfigDocument`
  - `V1/config/runtime.json`
  - `V1/config/runtime.example.json`
- Added an OpenAI-compatible adapter skeleton for:
  - `lmstudio`
  - `openai-compatible`
- Added service-layer runtime diagnostics:
  - model listing
  - runtime probing
  - error classification for unreachable/misconfigured runtimes
- Added bootstrap-time config compatibility:
  - `V1/config/runtime.json`
  - fallback import from legacy `config/nexus.yaml` backend settings
- Added direct `apiKey` support in V1 runtime descriptors for local OpenAI-compatible runtimes such as LM Studio
- Added `@nexus-v1/bootstrap-runtime`:
  - bootstrap request
  - runtime container
  - runtime kernel
  - doctor report
- Extended the V1 CLI skeleton with:
  - `doctor`
  - `models`
  - `ping`
  - config loading
  - default runtime selection
  - mock/real runtime fallback path
  - runtime model listing
  - probe-before-ping behavior

#### Build And Validation
- Removed `baseUrl`-driven TypeScript path resolution in favor of workspace package exports/types resolution
- Verified the V1 workspace now passes the first `tsc -b` build
- Exercised the CLI runtime commands:
  - `doctor`
  - `models`
  - `ping`
- Confirmed the current failure mode for unavailable local runtimes is now surfaced as structured network-unreachable diagnostics rather than raw crashes
- Standardized the V1 workspace on Bun for local developer commands:
  - `bun run doctor`
  - `bun run models`
  - `bun run ping`
  - `bun run tui`
- Confirmed Bun can execute the built CLI end-to-end with current workspace package resolution

#### Phase 3 State Skeleton
- Added `@nexus-v1/state-store`
- Added first-pass app/session/task/review store model
- Added event-driven state reduction for:
  - session start/restore
  - task creation/state
  - assistant message stream
  - review changes
- Added a unified focus target enum to support the future TUI shell
- Added the first React + Ink terminal shell:
  - header
  - messages section
  - review section
  - composer placeholder
  - status line
- Upgraded the TUI shell from static layout to first interactive flow:
  - local composer input buffer
  - Enter-to-submit behavior
  - query execution through `@nexus-v1/query-engine`
  - store updates driven by emitted query events
  - live terminal re-render from `state-store`
- Expanded the TUI shell with:
  - `Task strip`
  - `Messages`
  - `History`
  - `Review changes`
  - `Approval`

#### Bottom-Layer Agent Loop
- Added the first real `tool-runtime` execution chain:
  - tool registry
  - permission request model
  - permission decision
  - tool execution report
- Added the first real `permission-pipeline` policy evaluator with:
  - `readonly`
  - `interactive`
  - `auto`
  - `custom`
- Extended `query-engine` with the first explicit tool path:
  - `/tool ...` parsing
  - `tool.call`
  - `permission.request / resolved`
  - `tool.result`
  - `review.changes`
- Added initial built-in workspace tools:
  - `workspace.describe`
  - `workspace.write-note`
- Added CLI `run` mode for non-TUI task execution and bottom-layer validation
- Added the first interactive approval loop in the TUI:
  - `Y` allows
  - `N` denies
- Added the first minimal review loop in the TUI:
  - `A` accepts review changes
  - `R` reverts newly-created file changes
- Extended the real tool layer with:
  - `file.read`
  - `file.write`
  - `file.str_replace`
  - `shell.run`
- Extended `review-model` from data structures into a first real workflow:
  - filesystem-backed `applyReviewGroup()`
  - filesystem-backed `revertReviewGroup()`
  - existing-file restore using captured `beforeText`
  - new-file deletion using `isNewFile`
- Extended `permission-pipeline` with:
  - `PermissionScope`
  - override keys
  - override-aware evaluator creation
  - timeout-aware request model
- Extended `query-engine` with:
  - tool failure → `tool.failed` / `task.failed`
  - model-output `/tool ...` detection
  - first bounded multi-round tool loop
  - tool-result feedback reinjected as `tool` conversation messages
- Extended the interactive approval flow in the TUI with scoped allow actions:
  - `Y` → allow once
  - `T` → allow for task
  - `S` → allow for session
  - `W` → allow for workspace
  - `N` → deny
- Extended the real workspace/file tool layer with:
  - `workspace.list`
  - `file.grep`
- Extended the review flow from whole-review actions into selected-item review:
  - `j / k` to navigate review items
  - `a / r` to apply or revert the selected item
  - `A / R` to apply or revert the full review
- Improved `review-model` and `state-store` coordination so partial review actions keep remaining items active instead of clearing the whole review group

### Changed

#### Versioning
- Set the initial V1 workspace version to `1.0.0`
- Aligned `V1/` root and all Phase 0 package manifests to the same `1.0.0` baseline

#### README
- Updated `V1/README.md` to reflect that Phase 0 scaffolding already exists and V1 is now beyond the planning-only stage
- Updated `V1/README.md` again to reflect active Phase 1/Phase 2 progress
- Updated `V1/README.md` and the implementation roadmap to reflect that bottom-layer work now has:
  - a first tool loop
  - a first permission loop
  - a first interactive approval/review loop in the TUI
