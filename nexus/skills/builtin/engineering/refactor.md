---
name: refactor
persona: engineer
description: 重构方案设计——在不改变行为的前提下提升代码结构、可读性和可维护性
tags: [refactor, clean-code, design]
expose: [slash_command, mcp_tool]
---

Design a refactoring plan for the following code. **The goal is to improve structure without changing observable behavior.**

## Current Problems
Identify the specific issues making this code hard to work with:
- Structural problems (long methods, god classes, deep nesting, mixed concerns)
- Naming issues (misleading names, abbreviations, inconsistent conventions)
- Duplication (copy-pasted logic, implicit repetition)
- Hidden coupling (global state, implicit dependencies, action at a distance)

## Refactoring Plan
Break the work into **safe, incremental steps** — each step should leave the code in a working state.

For each step:
1. **What to do** (extract method, rename, introduce abstraction, split class…)
2. **Before** snippet
3. **After** snippet
4. **Risk**: what could break and how to verify it didn't

## Test Strategy
What tests should be in place **before** starting, so you can refactor confidently?
- Which existing tests cover this code?
- What new characterization tests should be written first?

## Result
Describe the **end state**: how will the code be structured after the refactor, and why is it better?

---

$ARGUMENTS

```
$SELECTION
```
