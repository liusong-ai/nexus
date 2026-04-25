---
name: prd
persona: product
description: 生成结构化产品需求文档（PRD）——问题定义、成功指标、范围、非目标和验收标准
tags: [product, prd, requirements, documentation]
expose: [slash_command, mcp_tool]
---

Write a Product Requirements Document (PRD) for the following feature or initiative.

---

# PRD: $ARGUMENTS

**Author**: [Name]
**Status**: Draft | Review | Approved
**Last Updated**: YYYY-MM-DD
**Target Release**: [Quarter / Sprint]

---

## Problem Statement
**In one paragraph**: Who has this problem, what is the problem, and why does it matter now?

> *"[User type] struggles to [do thing] because [root cause], which results in [business/user impact]."*

## Why Now
What makes this the right time to solve this? (market signal, user data, strategic priority, competitive pressure)

## Success Metrics
How will we know this feature is successful? Define metrics **before** building.

| Metric | Baseline | Target | Measurement Method |
|--------|----------|--------|-------------------|
| ...    | ...      | ...    | ...               |

Primary metric (north star for this feature): **[metric]**

## User Stories
For each target persona, the key jobs-to-be-done:

**[Persona 1]**
- As a [persona], I want to [action] so that [outcome]
- ...

**[Persona 2]** *(if applicable)*
- ...

## Scope

### In Scope (v1)
- [Feature / behavior 1]
- [Feature / behavior 2]

### Out of Scope (explicitly deferred)
- [Thing we're not building and why]

### Future Consideration
- [Ideas that may come in v2]

## Functional Requirements
Numbered list of specific behaviors the system must exhibit:

1. The system shall...
2. When [condition], the system shall...
3. ...

## Non-Functional Requirements
- Performance: [response time, throughput targets]
- Availability: [uptime requirements]
- Security: [access control, data sensitivity]
- Accessibility: [WCAG level]

## Open Questions
| Question | Owner | Due Date |
|----------|-------|----------|
| ...      | ...   | ...      |

## Dependencies
What other teams, systems, or decisions must be resolved before or during this work?

## Risks
| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| ...  | H/M/L       | H/M/L  | ...        |

---

$SELECTION
