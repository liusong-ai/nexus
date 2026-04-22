# Nexus V1 Workspace

This directory is the temporary repository-root home for the Nexus V1 rewrite.

Purpose:

- Hold the first V1 architecture experiments
- Keep V1 close to the current Nexus reference implementation
- Avoid starting the new codebase before the core V1 contracts are defined

Current status:

- Phase 0 scaffold created
- Core architecture and contract docs are being frozen before runtime implementation begins
- A minimal TypeScript monorepo skeleton now exists under:
  - `V1/apps`
  - `V1/packages`
  - `V1/docs`
- No production V1 runtime logic should be added until the following docs are treated as implementation baselines:
  - `V1/docs/product-plan.v1.zh-CN.md`
  - `V1/docs/design-system.v1.zh-CN.md`
  - `V1/docs/event-protocol.v1.zh-CN.md`
  - `V1/docs/task-state.v1.zh-CN.md`
  - `V1/docs/permission-model.v1.zh-CN.md`

Suggested next steps:

1. Freeze the V1 core contracts.
2. Convert the protocol docs into real TypeScript contracts.
3. Implement bootstrap/runtime assembly.
4. Implement the minimal query-engine and tool-runtime loop.
5. Build the React + Ink terminal MVP.
