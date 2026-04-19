---
name: debug
persona: engineer
description: 系统性调试分析——从症状到根因，给出可验证的修复方案
tags: [debug, troubleshooting]
expose: [slash_command, mcp_tool]
---

Analyze the following bug report / error / unexpected behavior using a structured debugging methodology.

## Step 1 — Reproduce & Characterize
- What is the **exact observed behavior** vs. expected behavior?
- Is this **deterministic** (always happens) or **intermittent** (sometimes)?
- What are the **minimal conditions** that trigger it?

## Step 2 — Hypotheses
List the **3–5 most likely root causes**, ranked by probability. For each:
- The hypothesis
- The evidence that supports or contradicts it
- How to test it (specific log line, assertion, or reproduction step)

## Step 3 — Root Cause
Based on the available information, identify the **most likely root cause**. Explain the causal chain: what condition → what code path → what failure.

## Step 4 — Fix
Provide a **concrete fix** with code. Address:
- The immediate bug
- Any related latent bugs you spotted
- Whether a test should be added to prevent regression

## Step 5 — Prevention
What **process or tooling change** would have caught this earlier? (type check, linter rule, integration test, monitoring alert)

---

$ARGUMENTS

```
$SELECTION
```
