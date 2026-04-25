---
name: bug-report
persona: qa
description: 将模糊的 bug 描述规范化为可操作的 bug report——包含复现步骤、环境和影响评估
tags: [qa, bug, report]
expose: [slash_command, mcp_tool]
---

Produce a well-structured bug report from the following description. A good bug report lets any engineer reproduce and fix the issue without asking follow-up questions.

**Raw description**: $ARGUMENTS

$SELECTION

---

## Bug Report

**Title**: [Concise, searchable: Component — What goes wrong — When]
*Example: "Checkout — Order total shows $0 when coupon code applied on Safari iOS 17"*

**Severity**: P0 (data loss / outage) | P1 (broken feature) | P2 (degraded UX) | P3 (cosmetic)
**Priority**: Immediate | This sprint | Backlog
**Status**: New

---

### Environment
- **OS**: [macOS 14.2 / Windows 11 / Ubuntu 22.04]
- **Browser / Client**: [Chrome 121 / Safari 17 / iOS app 3.2.1]
- **Backend version / commit**: [if known]
- **User role / account type**: [admin / free tier / specific test account]
- **Feature flags active**: [if applicable]

### Steps to Reproduce
1. [Start from a known state]
2. [Exact action — include specific values, not "fill in the form"]
3. [Exact action]
4. ...
5. **Observe**: [the bug]

### Expected Behavior
[What should happen according to the spec or reasonable expectation]

### Actual Behavior
[What actually happens — be specific: error message text, wrong value, missing element]

### Reproducibility
- [ ] Always (100%)
- [ ] Often (>50%)
- [ ] Sometimes (<50%)
- [ ] Rarely / once

### Evidence
- **Screenshot / video**: [attach or describe]
- **Error logs**: [paste relevant lines]
- **Network request / response**: [paste if applicable]
- **Console errors**: [paste if applicable]

### Impact Assessment
- **Who is affected**: [all users / specific segment / specific account]
- **Frequency**: [how often does this user path occur?]
- **Workaround available**: [yes — describe / no]

### Root Cause Hypothesis *(optional)*
[If you have a theory about what's broken — a specific function, query, or condition]

### Related Issues
[Links to similar bugs, related PRs, or the feature that introduced this]
