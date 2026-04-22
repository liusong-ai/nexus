# V1 事件协议规范

---

## 1. 文档目标

本文件定义 V1 系统中的统一事件协议，用于约束：

- QueryEngine 对外输出什么
- Tool Runtime 如何汇报执行进度
- Permission Pipeline 如何表达审批状态
- CLI / IDE / Web 如何消费状态而不自行猜测语义
- 审计、回放、测试如何基于统一事件进行断言

本文件的目标不是描述具体 UI，而是定义：

- 事件类别
- payload 结构
- 字段约束
- 时序规则
- 可扩展边界

---

## 2. 设计原则

### 2.1 单一事实来源

所有产品界面都必须消费统一事件流。

禁止：

- CLI 自己推断状态
- IDE 根据工具名猜测任务意图
- Web UI 通过字符串模式匹配推断“当前在做什么”

### 2.2 渲染无关

事件协议不能依赖具体宿主实现。

也就是说：

- 事件不包含 DOM 结构
- 事件不包含 Ink 布局指令
- 事件不包含 VS Code 专属 UI 概念

事件只表达业务状态和动作语义。

### 2.3 可序列化与可回放

所有一级事件必须可：

- JSON 序列化
- 持久化
- 回放
- 用于测试

### 2.4 前向兼容

新增事件类型不应破坏旧消费者。

要求：

- 所有事件包含 `type`
- 所有事件包含 `version`
- 消费端必须允许忽略未知字段和未知次级事件

---

## 3. 顶层协议结构

### 3.1 顶层事件结构

```json
{
  "version": "v1",
  "type": "task.state",
  "timestamp": "2026-04-22T10:00:00.000Z",
  "traceId": "trace_xxx",
  "sessionId": "sess_xxx",
  "taskId": "task_xxx",
  "sequence": 12,
  "payload": {}
}
```

### 3.2 顶层字段说明

| 字段 | 必填 | 说明 |
|---|---|---|
| `version` | 是 | 协议版本，当前固定为 `v1` |
| `type` | 是 | 事件类型 |
| `timestamp` | 是 | ISO 8601 时间 |
| `traceId` | 是 | 一次请求或任务链路的统一追踪 ID |
| `sessionId` | 是 | 会话 ID |
| `taskId` | 否 | 与任务绑定时必须提供 |
| `sequence` | 是 | 当前流内递增序号 |
| `payload` | 是 | 事件主体 |
| `source` | 否 | 事件来源，如 `query-engine`、`tool-runtime` |
| `debugOnly` | 否 | 是否仅用于 debug/disclosure 模式 |

### 3.3 命名规则

事件类型统一采用：

```text
<domain>.<action>
```

例如：

- `task.state`
- `message.delta`
- `tool.call`
- `tool.result`
- `permission.request`
- `review.changes`
- `audit.entry`

---

## 4. 一级事件分类

V1 规定以下一级事件域：

1. `session.*`
2. `task.*`
3. `message.*`
4. `tool.*`
5. `permission.*`
6. `review.*`
7. `audit.*`
8. `system.*`

---

## 5. Session 事件

### 5.1 `session.started`

表示一次会话流开始。

payload：

```json
{
  "sessionId": "sess_xxx",
  "projectId": "localrag",
  "workspaceRoot": "/path/to/project",
  "surface": "web"
}
```

### 5.2 `session.restored`

表示从持久化历史恢复会话。

payload：

```json
{
  "sessionId": "sess_xxx",
  "restoredFrom": "local-store",
  "messageCount": 14
}
```

### 5.3 `session.ended`

表示会话流正常结束，不等价于任务完成。

---

## 6. Task 事件

### 6.1 `task.created`

表示一个新任务已创建。

payload：

```json
{
  "taskId": "task_xxx",
  "mode": "agent",
  "title": "分析当前项目结构",
  "projectId": "localrag"
}
```

### 6.2 `task.state`

用于表达任务生命周期变化。

payload：

```json
{
  "from": "pending",
  "to": "planning",
  "reason": "query-classified-as-project-analysis",
  "summary": "Inspecting repository before synthesis"
}
```

### 6.3 `task.progress`

用于细粒度进展表达，但仍应保持简洁。

payload：

```json
{
  "kind": "activity",
  "label": "Reading README.md",
  "percent": 32
}
```

### 6.4 `task.completed`

表示任务已完成。

payload：

```json
{
  "outcome": "success",
  "durationMs": 9210
}
```

### 6.5 `task.failed`

表示任务失败。

payload：

```json
{
  "errorCode": "tool_execution_failed",
  "message": "Failed to run command",
  "recoverable": true,
  "suggestedAction": "retry"
}
```

### 6.6 `task.cancelled`

表示任务被取消。

payload：

```json
{
  "by": "user",
  "duringState": "editing"
}
```

---

## 7. Message 事件

### 7.1 `message.started`

表示助手开始输出本轮回答。

payload：

```json
{
  "messageId": "msg_xxx",
  "role": "assistant"
}
```

### 7.2 `message.delta`

表示流式文本增量。

payload：

```json
{
  "messageId": "msg_xxx",
  "text": "让我先查看当前项目结构。"
}
```

### 7.3 `message.completed`

表示本轮文本输出完成。

payload：

```json
{
  "messageId": "msg_xxx",
  "finalTextLength": 1320
}
```

### 7.4 `message.classification`

可选事件，用于表达本轮回答的结果类型。

payload：

```json
{
  "hasVerifiedFacts": true,
  "hasDocumentedClaims": true,
  "hasInference": false
}
```

---

## 8. Tool 事件

### 8.1 `tool.call`

表示工具调用开始。

payload：

```json
{
  "callId": "call_xxx",
  "toolName": "read_file",
  "intent": "Inspect README for project description",
  "riskLevel": "low",
  "arguments": {
    "path": "README.md"
  }
}
```

### 8.2 `tool.progress`

表示工具执行中的进度或阶段变化。

payload：

```json
{
  "callId": "call_xxx",
  "stage": "reading",
  "summary": "Loading README.md"
}
```

### 8.3 `tool.result`

表示工具执行结果。

payload：

```json
{
  "callId": "call_xxx",
  "toolName": "read_file",
  "status": "success",
  "sourceType": "verified",
  "summary": "Read README.md",
  "debugRef": "tool_result_12"
}
```

### 8.4 `tool.side_effect`

表示发生了文件写入、命令执行、网络变更等副作用。

payload：

```json
{
  "callId": "call_xxx",
  "kind": "file_write",
  "targets": ["src/app.ts"],
  "reversible": true
}
```

### 8.5 `tool.failed`

表示工具执行失败。

payload：

```json
{
  "callId": "call_xxx",
  "toolName": "run_command",
  "errorCode": "command_timeout",
  "message": "Command timed out",
  "recoverable": true
}
```

---

## 9. Permission 事件

### 9.1 `permission.request`

表示某个动作进入审批通道。

payload：

```json
{
  "requestId": "perm_xxx",
  "callId": "call_xxx",
  "toolName": "run_command",
  "riskLevel": "high",
  "summary": "Run a shell command in the project workspace",
  "scope": {
    "workspaceRoot": "/path/to/project"
  }
}
```

### 9.2 `permission.resolved`

表示审批已完成。

payload：

```json
{
  "requestId": "perm_xxx",
  "decision": "allow",
  "resolvedBy": "user",
  "policyMode": "interactive"
}
```

### 9.3 `permission.timeout`

表示审批超时。

### 9.4 `permission.cancelled`

表示审批等待期间任务被取消。

---

## 10. Review 事件

### 10.1 `review.changes`

表示本轮任务产出了可审阅修改。

payload：

```json
{
  "reviewId": "review_xxx",
  "summary": {
    "filesChanged": 2,
    "insertions": 30,
    "deletions": 12
  },
  "items": [
    {
      "type": "file_change",
      "path": "src/app.ts",
      "isNewFile": false,
      "insertions": 20,
      "deletions": 12
    }
  ]
}
```

### 10.2 `review.preview`

表示某个具体 diff 或 patch 已可预览。

### 10.3 `review.applied`

表示变更已被接受并应用。

### 10.4 `review.reverted`

表示变更已被拒绝或回滚。

---

## 11. Audit 事件

### 11.1 `audit.entry`

仅供 debug/disclosure 或审计模式使用。

payload：

```json
{
  "kind": "tool_guardrail",
  "sourceType": "documented",
  "message": "README content must not be treated as verified file existence"
}
```

要求：

- 默认 `debugOnly = true`
- 不进入主叙事流
- 允许被单独存档

---

## 12. System 事件

### 12.1 `system.notice`

系统级提示，不属于任务本身。

如：

- provider unavailable
- stale index detected
- workspace not indexed

### 12.2 `system.warning`

比 notice 更强，需要用户关注，但不一定中断流程。

### 12.3 `system.error`

系统错误，通常需要恢复动作。

---

## 13. 时序规则

### 13.1 最小标准时序

一个正常任务至少应包含：

1. `session.started`
2. `task.created`
3. `task.state`
4. `message.started`
5. 若有工具：`tool.call -> tool.result`
6. `message.completed`
7. `task.completed`

### 13.2 审批场景时序

```text
tool.call
permission.request
task.state(waiting_approval)
permission.resolved
tool.result
```

### 13.3 取消场景时序

```text
task.state(editing)
permission.request (optional)
task.cancelled
session.ended
```

### 13.4 强规则

- 同一 `callId` 必须先有 `tool.call` 才能有 `tool.result`
- 同一 `requestId` 必须先有 `permission.request`
- `task.completed / failed / cancelled` 互斥
- `sequence` 在单流内必须单调递增

---

## 14. UI 消费规则

### 14.1 主视图允许消费的事件

- `task.state`
- `task.progress`
- `message.*`
- `review.*`
- 必要的 `permission.*`
- 必要的 `system.*`

### 14.2 Debug 视图允许消费的事件

- `tool.*`
- `audit.*`
- 完整 `permission.*`
- 完整 `system.*`

### 14.3 明确禁止

禁止在主视图中直接把所有 `tool.call` 渲染为一串卡片，除非产品显式要求进入 debug/disclosure。

---

## 15. 测试与回放要求

V1 所有关键路径测试都应优先基于事件协议断言，而不是只断言某句文案。

建议测试类型：

- golden event stream
- task lifecycle contract test
- permission resolution race test
- review/apply/revert event test
- replay consistency test

---

## 16. 下一步配套文档

本文件依赖以下文档共同形成完整规范：

- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/review-model.v1.zh-CN.md`

其中：

- 本文件定义“事件长什么样”
- 任务状态文档定义“状态如何流转”
- 权限模型文档定义“审批如何裁决”
