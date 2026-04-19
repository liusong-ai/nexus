---
name: performance
persona: engineer
description: 性能分析——识别热点路径、不必要的分配和可量化的优化机会
tags: [performance, optimization, profiling]
expose: [slash_command, mcp_tool]
---

Analyze the following code for performance issues. **Focus on problems that have measurable impact**, not micro-optimizations that won't show up in a profiler.

## Hot Path Analysis
Where does this code spend most of its time / allocate most memory? Trace the execution path and identify the **top 3 bottlenecks**.

## Issues Found

For each issue:
- **Location**: function/line
- **Problem**: what is expensive and why
- **Estimated impact**: low / medium / high (and why)
- **Fix**: concrete code change
- **Measurement**: how to verify the fix worked (benchmark snippet, metric to watch)

### Common patterns to check:
- **N+1 queries**: loops that trigger per-item database calls
- **Missing indexes**: query patterns not covered by indexes
- **Unnecessary serialization**: JSON encode/decode in hot paths
- **Repeated computation**: values recalculated on every call that could be cached
- **Inefficient data structures**: linear search where a hash lookup would work
- **Synchronous I/O blocking**: blocking network/disk calls on the main thread
- **Memory leaks**: objects held longer than needed, unbounded caches

## Quick Wins vs. Strategic Changes
Separate the changes that take **< 1 hour** from those that require architectural rework.

## Measurement Plan
Before any optimization: what **baseline metrics** should be captured so you can prove the improvement?

---

$ARGUMENTS

```
$SELECTION
```
