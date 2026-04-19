---
name: explain
persona: engineer
description: 深度解释代码——从整体结构到关键细节，帮助快速建立理解
tags: [explain, documentation, onboarding]
expose: [slash_command, mcp_tool]
---

Explain the following code clearly and completely. Assume the reader is a competent engineer who is **new to this codebase**.

## What It Does (30-second summary)
One short paragraph: the purpose of this code and the problem it solves.

## How It Works
Walk through the logic **step by step**. For each non-obvious section:
- What is happening
- Why it is done this way (not just what)
- Any invariants or preconditions that must hold

Use inline code references like `functionName()` or `variableName` when referring to specific parts.

## Key Design Decisions
What choices were made here that aren't obvious from the code alone?
- Algorithm or data structure choices
- Performance tradeoffs
- Why edge cases are (or aren't) handled

## Gotchas & Surprises
What would trip up someone working with this code for the first time?
- Non-obvious side effects
- Implicit assumptions
- Places where the implementation diverges from what the name suggests

## How to Extend It
If someone needed to add a new feature in this area, what would they need to understand or modify?

---

$ARGUMENTS

```
$SELECTION
```
