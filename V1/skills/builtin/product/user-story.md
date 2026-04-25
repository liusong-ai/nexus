---
name: user-story
persona: product
description: 将功能需求拆分为规范的用户故事——包含验收标准、边界情况和技术备注
tags: [product, agile, user-story, requirements]
expose: [slash_command, mcp_tool]
---

Break down the following feature or requirement into well-formed user stories ready for sprint planning.

**Feature / requirement to decompose**: $ARGUMENTS

$SELECTION

---

For each story, use this format:

---

### Story [N]: [Short title]

**As a** [specific user persona]
**I want to** [take this action / see this information]
**So that** [I achieve this outcome / solve this problem]

**Story Points**: [1 / 2 / 3 / 5 / 8 — and why]

**Acceptance Criteria** (testable, binary — done or not done):
- [ ] Given [context], when [action], then [observable result]
- [ ] Given [context], when [action], then [observable result]
- [ ] ...

**Edge Cases & Error States**:
- What happens when [invalid input / missing data / timeout]?
- What happens when [user lacks permission]?
- What happens when [dependency is unavailable]?

**Technical Notes** *(for engineering, not acceptance criteria)*:
- Any known constraints or implementation hints
- API changes required
- Data migration needed?

**Definition of Done**:
- [ ] Acceptance criteria met
- [ ] Unit tests written
- [ ] Accessibility verified
- [ ] Product review passed

---

After all stories, add:

## Story Map
Show how the stories relate — which are the core path (MVP) vs. enhancements:

**MVP (must ship together)**:
- Story 1, Story 2, ...

**Enhancement (can follow)**:
- Story 3, Story 4, ...

## Unknowns / Spikes Needed
List any questions that need a technical spike before estimation is reliable.
