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

### Changed

#### Versioning
- Set the initial V1 workspace version to `1.0.0`
- Aligned `V1/` root and all Phase 0 package manifests to the same `1.0.0` baseline

#### README
- Updated `V1/README.md` to reflect that Phase 0 scaffolding already exists and V1 is now beyond the planning-only stage
