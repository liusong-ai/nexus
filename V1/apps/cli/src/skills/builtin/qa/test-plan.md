---
name: test-plan
persona: qa
description: 生成完整的测试计划——覆盖范围、策略、环境要求和风险评估
tags: [qa, testing, test-plan, strategy]
expose: [slash_command, mcp_tool]
---

Write a test plan for the following feature or system. A test plan answers: **what are we testing, how, and how will we know when we're done?**

---

# Test Plan: $ARGUMENTS

**Feature / System**: ...
**QA Engineer**: [Name]
**Target Release**: [Date / Sprint]
**Review Status**: Draft | Approved

---

## Scope

### In Scope
- [What this test plan covers]

### Out of Scope
- [What is explicitly not tested here and why]

## Risk Assessment
Identify the **highest-risk areas** — these get the most thorough testing.

| Area | Risk Level | Why | Test Depth |
|------|-----------|-----|------------|
| ...  | H/M/L     | ... | Deep/Standard/Smoke |

## Test Strategy

### Functional Testing
Key user flows to validate end-to-end:
1. **Happy path**: [describe the primary success scenario]
2. **Alternate flows**: [valid variations]
3. **Error flows**: [what should fail gracefully]

### Boundary & Edge Cases
- Empty inputs / zero values
- Maximum values / large datasets
- Special characters, Unicode, SQL injection attempts
- Concurrent operations
- [Feature-specific edges]

### Integration Testing
Which external systems, APIs, or services does this touch? How will each integration be tested?

### Performance Testing *(if applicable)*
- Load targets: [expected concurrent users / TPS]
- Acceptance threshold: [response time at p95]
- Tool: [k6 / Locust / JMeter]

### Security Testing *(if applicable)*
- Authentication bypass attempts
- Authorization (can user A access user B's data?)
- Input validation (XSS, injection)

## Test Environment Requirements
- [ ] Environment: [staging / dedicated QA / local]
- [ ] Test data: [what seed data is needed]
- [ ] Feature flags: [which flags must be enabled]
- [ ] Dependencies: [mocked or real]
- [ ] Access: [accounts, credentials, permissions needed]

## Entry / Exit Criteria

**Entry** (when can testing begin?):
- [ ] Feature deployed to test environment
- [ ] Smoke test passing
- [ ] Test data available

**Exit** (when are we done?):
- [ ] All high-priority test cases executed
- [ ] Zero P0/P1 open bugs
- [ ] [Coverage target] met
- [ ] Performance targets met

## Defect Management
- **P0** (show-stopper): blocks release, must fix immediately
- **P1** (critical): must fix before release
- **P2** (major): should fix before release, PM call if not
- **P3** (minor): log for backlog

---

$SELECTION
