---
name: adr
persona: architect
description: 生成架构决策记录（ADR）——捕捉决策的上下文、选项、结果和后果
tags: [architecture, adr, documentation, decision]
expose: [slash_command, mcp_tool]
---

Write an Architecture Decision Record (ADR) for the following decision. ADRs capture *why* a decision was made, not just *what* was decided — they are the most important architectural documentation.

Use this format:

---

# ADR-XXX: $ARGUMENTS

**Status**: Proposed | Accepted | Deprecated | Superseded by ADR-YYY
**Date**: YYYY-MM-DD
**Deciders**: [list the people involved]

## Context
What is the situation that forces a decision? Describe:
- The problem being solved
- The constraints in play (technical, organizational, timeline)
- Why the decision can't be deferred

## Decision Drivers
What are the key forces shaping this decision?
- Must-haves (non-negotiable requirements)
- Nice-to-haves (preferred but not blocking)
- Anti-goals (things we are explicitly not trying to do)

## Options Considered

### Option 1: [Name]
**Description**: What this approach entails.
**Pros**: ...
**Cons**: ...

### Option 2: [Name]
**Description**: ...
**Pros**: ...
**Cons**: ...

### Option 3: [Name] *(if applicable)*
...

## Decision
**We will**: [chosen option and one-sentence rationale]

The primary reason for this choice over the alternatives: [key differentiator].

## Consequences

**Positive**:
- ...

**Negative / Accepted Tradeoffs**:
- ...

**Risks & Mitigations**:
- ...

## Revisit Trigger
Under what conditions should this decision be revisited? (e.g., "if traffic exceeds 10k RPS", "if we add a mobile client")

---

$SELECTION
