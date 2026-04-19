---
name: design-review
persona: architect
description: 架构方案评审——从可行性、扩展性、风险和替代方案四个维度给出结构化意见
tags: [architecture, design, review]
expose: [slash_command, mcp_tool]
---

Review the following technical design or architecture proposal as a principal architect.

## Assumptions & Missing Information
Before evaluating, list what is **assumed but not stated** and what **information is missing**. Wrong assumptions invalidate the entire design.

## Feasibility
Can this design actually achieve its stated goals?
- Does it correctly solve the core problem?
- Are there any technical showstoppers?
- Does it fit within the stated constraints (team, timeline, budget, existing stack)?

## Scalability & Resilience
How does this behave under stress?
- What breaks first at 10x current load?
- What happens when each dependency fails?
- Are there single points of failure?
- Where are the bottlenecks (CPU, I/O, memory, network)?

## Risks
What could go wrong, ranked by probability × impact?

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| ...  | H/M/L       | H/M/L  | ...        |

## Alternatives Considered
What other approaches exist? For the top 1–2 alternatives:
- How do they compare on the key tradeoffs?
- Why might this design be preferred (or not)?

## Recommendations
- **Must address before proceeding**: blocking issues
- **Should address in v1**: important but not blocking
- **Future consideration**: good ideas for later iterations

---

$ARGUMENTS

$SELECTION
