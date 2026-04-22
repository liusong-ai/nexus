# V1 工具系统规范

---

## 1. 文档目标

本文件定义 V1 的工具系统，包括：

- Tool Registry
- Tool Runtime
- Tool 分类
- 工具校验与执行边界
- 工具结果、副作用、上下文修正的统一模型

本文件对应 Claude Code 的：

- Tool Registry
- File Tools
- Shell Tools
- Agent Tools
- External Tools
- Permission Gate
- Execute

---

## 2. 核心原则

### 2.1 统一注册

所有工具都必须经过统一 registry 注册。

禁止：

- 在 QueryEngine 中直接硬编码工具逻辑
- 在 UI 层直接发起工具副作用
- 插件绕过 registry 直接执行系统能力

### 2.2 意图先于执行

工具执行前必须先形成标准化“意图对象”。

即流程必须是：

```text
input -> validate -> classify -> permission -> execute -> emit result
```

### 2.3 副作用显式化

工具结果必须区分：

- `result`
- `sideEffect`
- `contextModifier`

不能把“读文件文本”和“已修改文件”混在同一个返回值里。

---

## 3. 工具分类模型

### 3.1 一级分类

V1 建议至少支持以下工具域：

1. `file`
2. `shell`
3. `system`
4. `external`
5. `agent`
6. `communication`
7. `workspace`

### 3.2 文件工具

包括：

- read
- write
- patch
- replace
- glob
- grep
- stat

### 3.3 Shell 工具

包括：

- run command
- start process
- stop process
- inspect process

### 3.4 System 工具

包括：

- environment
- config
- process info
- runtime info

### 3.5 External 工具

包括：

- web search
- web fetch
- MCP
- LSP

### 3.6 Agent 工具

包括：

- subtask
- delegate
- fork
- coordinator handoff

### 3.7 Communication 工具

包括：

- ask user
- send message
- present approval

---

## 4. Tool Definition 契约

### 4.1 注册接口

建议：

```ts
defineTool({
  name,
  domain,
  inputSchema,
  riskProfile,
  handler,
  contextModifier,
})
```

### 4.2 必备字段

| 字段 | 说明 |
|---|---|
| `name` | 工具名，唯一 |
| `domain` | 所属工具域 |
| `description` | 面向系统的语义说明 |
| `inputSchema` | 输入约束 |
| `riskProfile` | 风险模型 |
| `handler` | 执行逻辑 |
| `supportsDryRun` | 是否支持 dry-run |
| `producesReview` | 是否会形成 review changes |

### 4.3 风险画像

工具定义必须声明：

- read-only / write / network / process
- reversible / irreversible
- workspace-bound / system-wide

---

## 5. Tool Runtime 流程

标准执行流程：

1. 输入标准化
2. schema 校验
3. 工具分类
4. 风险计算
5. 权限裁决
6. 执行
7. sideEffect 记录
8. contextModifier 应用
9. result 事件发射

---

## 6. Tool Result 模型

### 6.1 标准结果结构

```ts
type ToolResult = {
  status: 'success' | 'failed'
  summary: string
  data?: unknown
  sideEffects?: ToolSideEffect[]
  contextModifiers?: ContextModifier[]
  reviewChanges?: ReviewChange[]
}
```

### 6.2 SideEffect

例如：

- file write
- file delete
- command execute
- network call

### 6.3 ContextModifier

例如：

- 把新读到的 README 摘要加入上下文
- 把执行结果加入后续推理上下文

### 6.4 ReviewChange

例如：

- patch
- file change
- snippet edit

这个模型将与 `review-model.v1.zh-CN.md` 对齐。

---

## 7. 并发规则

### 7.1 默认策略

默认：

- 不并发
- 不只读
- 不共享上下文修改

只有显式声明后才放宽。

### 7.2 推荐并发层次

- 只读工具可并发
- 写入工具串行
- context modifier 串行
- review mutation 串行

### 7.3 原因

这样可以减少：

- 写冲突
- 上下文污染
- 非确定性测试失败

---

## 8. Agent Tool 特殊规则

Agent tool 不是普通工具的简单变种，必须额外声明：

- 是否产生子任务
- 是否共享上下文
- 是否共享权限范围
- 是否共享工作区

建议：

- agent delegation 进入单独的 task tree
- 不允许与普通 file tool 混在同一个审阅流里

---

## 9. Sandbox 与执行边界

工具运行时应与 sandbox 模型解耦，但必须对接它。

要求：

- Tool Runtime 只表达意图和执行请求
- Sandbox 决定资源限制、网络限制、进程限制

这部分会由：

- `sandbox-model.v1.zh-CN.md`

进一步定义。

---

## 10. 测试要求

至少覆盖：

1. registry 注册冲突
2. schema 校验失败
3. permission deny 不得执行
4. read-only 工具并发执行
5. write tool 串行执行
6. sideEffect 正确记录
7. contextModifier 顺序执行
8. reviewChanges 正确产出

---

## 11. 与其他文档关系

本文件配套：

- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/review-model.v1.zh-CN.md`
- `V1/docs/sandbox-model.v1.zh-CN.md`
