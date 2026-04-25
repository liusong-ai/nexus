---
name: test-case
persona: qa
description: 为指定功能生成详细测试用例——包含前置条件、步骤、预期结果和边界情况
tags: [qa, testing, test-case]
expose: [slash_command, mcp_tool]
---

Generate detailed test cases for the following functionality. Each test case must be **independently executable** — no implicit dependencies on other test cases.

**Functionality to test**: $ARGUMENTS

$SELECTION

---

## Test Cases

For each test case:

---

### TC-[N]: [Descriptive title — what behavior is being verified]

**Category**: Functional | Edge Case | Error Handling | Security | Performance
**Priority**: P0 / P1 / P2 / P3
**Automation**: Automate / Manual-only / Automate-later

**Preconditions**:
- [State the system must be in before this test]
- [User role / permissions required]
- [Test data that must exist]

**Test Steps**:
1. [Exact action]
2. [Exact action]
3. ...

**Expected Result**:
- [Specific, observable outcome — not "it works"]
- [UI state, API response, database change, etc.]

**Actual Result**: [Leave blank — filled during execution]
**Pass / Fail**: [ ]

---

## Test Coverage Summary
After all cases, provide:

| Category | Count | Notes |
|----------|-------|-------|
| Happy path | N | |
| Alternate flows | N | |
| Error handling | N | |
| Edge cases | N | |
| Security | N | |

## Automation Candidates
Which test cases are highest-value to automate? Why?

## Gaps & Assumptions
What couldn't be tested here, and what is assumed about the environment or test data?
