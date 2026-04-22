# V1 Multi-Agent Orchestration 规范

---

## 1. 文档目标

本文件定义 V1 的多智能体编排边界。

即使 V1 首阶段不完整实现 multi-agent，也必须先定义：

- 什么是 subtask / delegate / fork
- 主任务与子任务如何关联
- 权限和工作区如何传播

并明确：

- V1 的主特色之一是 **多个本地大模型驱动的 subagent 协同**
- 多 Agent 的价值不只是“多开几个 worker”，而是让不同能力画像的本地模型各自处理更合适的任务

---

## 2. 角色模型

建议预留以下角色：

- Main Agent
- Local Worker
- Remote Worker
- Forked Agent
- Memory / Research Agent

首阶段重点角色：

- `Main Agent`
- `Local Worker / SubAgent`
- `Forked Agent`

首阶段不要求完整实现的角色：

- `Remote Worker`
- 独立记忆代理集群

---

## 3. 核心原则

### 3.1 主任务优先

所有子代理都必须挂在主任务树下。

### 3.2 工作区隔离

子代理必须明确：

- 是否共享工作区
- 是否共享分支
- 是否有独立 sandbox

### 3.3 权限不自动继承放宽

父任务的高权限不应默认传给子任务。

### 3.4 多模型优先于单模型万能

V1 多 Agent 设计的核心假设是：

- 不同本地模型有不同强项
- 主 Agent 不应强迫单一模型承担所有任务
- 子任务应可根据能力画像路由到不同模型

例如：

- 大模型负责规划与综合
- 轻量模型负责快速 grep / 整理 / 分类
- 代码模型负责 patch / edit / refactor
- 长上下文模型负责总结与压缩

---

## 4. Task Tree 模型

建议：

```ts
type TaskNode = {
  taskId: string
  parentTaskId?: string
  role: 'main' | 'worker' | 'fork'
  workspaceScope: 'shared' | 'isolated'
  modelProfile?: string
  modelId?: string
}
```

说明：

- `modelProfile` 表示能力画像，如 `planner`、`coder`、`summarizer`
- `modelId` 表示当前实际绑定的本地模型

---

## 5. 调用语义

支持：

- delegate
- fork
- subtask
- join / collect result

并建议增加：

- `routeByCapability`
- `fallbackModel`
- `collectStructuredResult`

也就是说，编排层不只决定“派给谁”，还要决定：

- 派给什么类型的模型
- 如果该模型不可用，用什么回退
- 子任务结果是否以结构化形式回收

---

## 6. 首阶段建议

V1 首阶段不建议完整实现远程多 agent。

建议只预留：

- task tree
- fork contract
- isolated workspace hooks

但建议在首阶段必须实现：

- 单主 Agent + 多本地 SubAgent
- 子任务到模型能力画像的路由
- 本地模型不可用时的降级 / fallback
- 结构化子任务结果汇总

原因：

- 这是 V1 与当前 Nexus 的最重要差异化能力之一
- 也是“本地 AI 编程代理平台”最值得成立的特性之一

---

## 7. 与其他文档关系

配套文档：

- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/tool-system.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/services-layer.v1.zh-CN.md`
