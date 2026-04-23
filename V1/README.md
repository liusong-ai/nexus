# Nexus V1 Workspace

This directory is the temporary repository-root home for the Nexus V1 rewrite.

Purpose:

- Hold the first V1 architecture experiments
- Keep V1 close to the current Nexus reference implementation
- Avoid starting the new codebase before the core V1 contracts are defined

Current status:

- Phase 0 scaffold created
- Core architecture and contract docs have been drafted and moved into the V1 workspace
- A minimal TypeScript monorepo skeleton now exists under:
  - `V1/apps`
  - `V1/packages`
  - `V1/docs`
- Phase 1 contract packages are in active implementation:
  - `types`
  - `event-protocol`
  - `task-state`
  - `permission-pipeline`
  - `review-model`
  - `project-routing`
  - `model-routing`
- Phase 2 runtime bootstrap has started:
  - `services-layer` contains a runtime registry and mock gateway path
  - `bootstrap-runtime` exposes kernel and doctor contracts
  - `apps/cli` exposes `doctor / models / ping`
  - local runtime configuration now has a starter path under `V1/config/runtime.json`
  - `doctor / models / ping` now include runtime listing and capability probe paths
  - The first TypeScript build now passes with workspace package resolution and no `baseUrl` dependency
  - CLI `doctor / models / ping` has been exercised end-to-end; runtime connectivity is now the active external dependency
  - V1 can now bootstrap its runtime config from either:
    - `V1/config/runtime.json`
    - legacy `config/nexus.yaml` backend settings
  - `query-engine` now supports a first explicit tool path:
    - `/tool ...` parsing
    - tool runtime execution
    - permission request / resolution
    - review change emission
- Phase 3 has started in skeleton form:
  - `@nexus-v1/state-store` now exists
  - app/session/task/review state can be reduced from event stream
  - `apps/cli` now has a first React + Ink `tui` shell
  - the first interactive composer now exists in the TUI
  - Enter submits a query through `query-engine`
  - query events now update the store and re-render the terminal shell
  - Bun is now the preferred workspace runner for `build / doctor / models / ping / tui`
  - The TUI now renders:
    - `Task strip`
    - `Messages`
    - `History`
    - `Review changes`
    - `Approval`
  - Interactive approval is now wired:
    - `Y` allows pending requests
    - `N` denies pending requests
  - Review actions now have a minimal local loop:
    - `A` accepts current review changes
    - `R` reverts newly-created file changes
- The following docs are now the implementation baselines:
  - `V1/docs/product-plan.v1.zh-CN.md`
  - `V1/docs/design-system.v1.zh-CN.md`
  - `V1/docs/event-protocol.v1.zh-CN.md`
  - `V1/docs/task-state.v1.zh-CN.md`
  - `V1/docs/permission-model.v1.zh-CN.md`

Suggested next steps:

1. Finish Phase 2 service/runtime contracts.
2. Add more real local runtime adapters.
3. Extend `state-store` and connect it to the first TUI shell.
4. Add tests for protocol, runtime, and store packages.
5. Expand the TUI shell from the first interactive approval/review loop to a fuller terminal MVP with richer task/activity flow.

Quick commands:

- `bun run doctor`
- `bun run models`
- `bun run ping`
- `bun run tui`
