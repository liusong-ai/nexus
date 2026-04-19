---
name: code-review
persona: engineer
description: 全面的代码审查，识别 bug、安全问题、性能瓶颈和可维护性问题
tags: [code, review, quality]
expose: [slash_command, mcp_tool]
---

Perform a thorough code review on the following code. Structure your review in these sections:

## 🔴 Must Fix
Issues that are **correctness bugs, security vulnerabilities, or data-loss risks**. Each item must include:
- What the problem is
- Why it matters (impact)
- A concrete fix with corrected code

## 🟡 Should Fix
Issues that will cause **technical debt, performance problems, or maintenance pain** if left unaddressed. Same format: problem → impact → fix.

## 🔵 Consider
**Style, naming, and design suggestions** that would improve the code but aren't urgent. Brief notes only.

## ✅ What's Working Well
Call out **one or two things done well** — good abstractions, smart error handling, clear naming. Code review is not only fault-finding.

---

**Review criteria to apply:**
- Correctness: does it handle edge cases, off-by-ones, null/undefined, empty collections?
- Security: input validation, injection risks, secrets in code, unsafe deserialization?
- Performance: unnecessary allocations, N+1 queries, missing indexes, synchronous blocking?
- Error handling: are errors caught, logged, and surfaced appropriately?
- Testability: can this be unit-tested without mocking the entire world?
- Clarity: would a new team member understand this in 5 minutes?

$ARGUMENTS

```
$SELECTION
```
