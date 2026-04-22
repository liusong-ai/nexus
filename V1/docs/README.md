# V1 Planning Docs

This directory stores the V1 planning and design documents for the future TypeScript-first rewrite.

Current documents:

- `project-background.v1.zh-CN.md`: V1 project background, environment constraints, and local-runtime baseline
- `product-plan.v1.zh-CN.md`: V1 architecture, migration, and implementation plan
- `design-system.v1.zh-CN.md`: V1 design system, interaction rules, and component standards
- `event-protocol.v1.zh-CN.md`: V1 unified event schema and stream contract
- `task-state.v1.zh-CN.md`: V1 task lifecycle and state transitions
- `permission-model.v1.zh-CN.md`: V1 permission, approval, and audit model
- `bootstrap-runtime.v1.zh-CN.md`: V1 bootstrap, dependency assembly, and runtime startup flow
- `tool-system.v1.zh-CN.md`: V1 tool registry, runtime, and execution semantics
- `state-store.v1.zh-CN.md`: V1 app/session/task/review store model
- `services-layer.v1.zh-CN.md`: V1 service boundary and provider integration layer
- `terminal-ui-architecture.v1.zh-CN.md`: V1 React + Ink terminal structure
- `review-model.v1.zh-CN.md`: V1 unified review/apply/revert model
- `plugin-sdk.v1.zh-CN.md`: V1 plugin and extension boundaries
- `multi-agent-orchestration.v1.zh-CN.md`: V1 multi-agent and subagent coordination model
- `sandbox-model.v1.zh-CN.md`: V1 sandbox and isolation model
- `implementation-roadmap.v1.zh-CN.md`: V1 development order, phase priorities, and execution roadmap

Planned companion documents:

- `adr-index.v1.zh-CN.md`

## Reading Order

### Phase 0: Background and scope

Read first:

1. `project-background.v1.zh-CN.md`
2. `product-plan.v1.zh-CN.md`

Goal:

- Understand why V1 exists
- Understand why V1 is a new project rather than an in-place rewrite
- Understand local hardware, runtime, and product constraints

### Phase 1: Product and interaction language

Read next:

1. `design-system.v1.zh-CN.md`
2. `review-model.v1.zh-CN.md`

Goal:

- Freeze the user-facing language
- Freeze review/apply/revert semantics
- Prevent UI drift before implementation

### Phase 2: Core contracts

Read next:

1. `event-protocol.v1.zh-CN.md`
2. `task-state.v1.zh-CN.md`
3. `permission-model.v1.zh-CN.md`
4. `sandbox-model.v1.zh-CN.md`

Goal:

- Freeze the event schema
- Freeze lifecycle transitions
- Freeze security and approval semantics

### Phase 3: Runtime architecture

Read next:

1. `bootstrap-runtime.v1.zh-CN.md`
2. `tool-system.v1.zh-CN.md`
3. `state-store.v1.zh-CN.md`
4. `services-layer.v1.zh-CN.md`
5. `terminal-ui-architecture.v1.zh-CN.md`

Goal:

- Define how the system starts
- Define where execution happens
- Define how UI reads state
- Define how the terminal product is structured

### Phase 4: Advanced capability layer

Read next:

1. `multi-agent-orchestration.v1.zh-CN.md`
2. `plugin-sdk.v1.zh-CN.md`
3. `model-routing.v1.zh-CN.md`

Goal:

- Define subagent orchestration
- Define plugin boundaries
- Define how multiple local models are routed and coordinated

### Phase 5: Architecture governance

Read last:

1. `adr-index.v1.zh-CN.md`
2. `implementation-roadmap.v1.zh-CN.md`

Goal:

- Centralize the non-negotiable architectural decisions
- Keep later implementation aligned with the original V1 intent

## Priority

### P0: Must freeze before code

- `project-background.v1.zh-CN.md`
- `product-plan.v1.zh-CN.md`
- `design-system.v1.zh-CN.md`
- `event-protocol.v1.zh-CN.md`
- `task-state.v1.zh-CN.md`
- `permission-model.v1.zh-CN.md`
- `sandbox-model.v1.zh-CN.md`
- `bootstrap-runtime.v1.zh-CN.md`
- `tool-system.v1.zh-CN.md`
- `state-store.v1.zh-CN.md`

### P1: Strongly recommended before MVP

- `services-layer.v1.zh-CN.md`
- `terminal-ui-architecture.v1.zh-CN.md`
- `review-model.v1.zh-CN.md`
- `model-routing.v1.zh-CN.md`
- `implementation-roadmap.v1.zh-CN.md`

### P2: Can evolve after the first core runtime exists

- `plugin-sdk.v1.zh-CN.md`
- `multi-agent-orchestration.v1.zh-CN.md`
- `adr-index.v1.zh-CN.md`

Current strategy:

- Keep V1 planning inside this repository for now
- Use the current Nexus codebase as a reference implementation
- Build the new V1 codebase incrementally under `V1/`
- Extract to a dedicated repository later when the architecture and contracts are stable
