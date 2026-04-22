# V1 模型路由规范

---

## 1. 文档目标

本文件定义 V1 的模型路由机制，用于支持：

- 单任务中的多模型协作
- 主 Agent 与多个 SubAgent 的模型分工
- 本地模型能力差异下的稳定降级
- 不同 surface 对同一模型路由规则的一致理解

本文件的核心前提是：

- **V1 不以单模型万能为前提**
- **V1 的特色能力之一，是多个本地大模型驱动的多 Agent 协同**

---

## 2. 设计原则

### 2.1 路由按能力画像，不按模型名硬编码

系统不应把：

- `qwen/qwen3.6-35b-a3b`
- `openai/gpt-oss-20b`
- `qwen/qwen3-coder-next`

这种具体模型名直接写进业务逻辑中作为长期依赖。

相反，系统应先定义能力画像，例如：

- `planner`
- `coder`
- `summarizer`
- `inspector`
- `fast-checker`

然后通过映射层把真实模型绑定到这些画像。

### 2.2 路由是系统行为，不是 UI 行为

模型选择 UI 只是提供：

- 偏好
- 限制
- 覆盖

真正的模型路由逻辑必须在核心引擎中完成。

### 2.3 模型不可用必须可回退

本地模型环境天然存在：

- 模型没加载
- 模型容量不足
- 响应不稳定
- tool calling 支持不完整

因此模型路由必须内建：

- fallback
- degrade
- capability probe

### 2.4 单任务可多模型

V1 中的一个任务可以：

- 主 Agent 用一个模型做规划
- SubAgent 用另一个模型读代码
- Code worker 用第三个模型生成 patch

这不是异常情况，而是设计目标之一。

---

## 3. 核心概念

### 3.1 ModelProfile

表示能力画像，而不是具体模型。

建议最小画像集：

- `planner`
- `coder`
- `summarizer`
- `inspector`
- `fast-checker`
- `fallback-general`

### 3.2 ModelBinding

表示某个画像当前绑定的具体模型。

```ts
type ModelBinding = {
  profile: string
  modelId: string
  runtime: 'lmstudio' | 'ollama' | 'mlx' | 'openai-compatible'
  priority: number
}
```

### 3.3 CapabilitySet

表示某个模型的能力集。

例如：

- stream support
- tool call support
- text-mode tool fallback
- long-context friendly
- strong code editing
- fast low-cost local inference

### 3.4 RoutingDecision

表示一次任务或子任务最终采用的模型决策。

```ts
type RoutingDecision = {
  taskId: string
  profile: string
  modelId: string
  reason: string
  fallbackFrom?: string
}
```

---

## 4. 路由层级

### 4.1 一级：用户显式覆盖

当用户明确要求：

- 本轮使用某模型
- 某类任务用某模型

则优先级最高，但仍可受安全或能力限制约束。

### 4.2 二级：任务画像路由

系统根据任务类型决定画像，例如：

- 项目结构分析 -> `inspector`
- 规划拆解 -> `planner`
- 代码生成 -> `coder`
- 结果整合 -> `summarizer`

### 4.3 三级：运行时能力回退

若当前绑定模型不满足能力要求，则回退到：

- 同画像备选模型
- 或 `fallback-general`

---

## 5. 任务与模型绑定

### 5.1 主任务

主任务必须记录：

- 主模型
- 所属画像
- 路由原因

### 5.2 子任务

子任务必须额外记录：

- 是否与父任务共享模型
- 是否为独立画像
- 是否是回退模型

### 5.3 记录要求

这些绑定信息应进入：

- task metadata
- audit trace
- debug overlay

但不应默认进入普通用户主视图。

---

## 6. 推荐路由策略

### 6.1 规划类任务

优先：

- 更强逻辑规划模型
- 更稳定的长上下文模型

### 6.2 代码生成 / 修改类任务

优先：

- 强代码模型
- 对 patch / refactor 表现稳定的模型

### 6.3 快速检查类任务

优先：

- 轻量快模型
- 低延迟、低成本模型

### 6.4 整合总结类任务

优先：

- 摘要能力强
- 长上下文整合能力较稳的模型

---

## 7. 本地模型现实约束

### 7.1 当前环境基线

当前 V1 的现实前提来自现有开发环境：

- Mac Studio
- Apple Silicon
- 128 GB 内存
- 本地 LM Studio runtime

这已经是较强的本地环境，但仍需控制：

- 同时加载模型数量
- 常驻 agent 数量
- 长上下文并发
- 重型多模型流水线

### 7.2 路由必须考虑资源预算

路由策略不能只考虑“效果”，还要考虑：

- 是否已加载
- 切换成本
- 内存占用
- 延迟预算

因此模型路由需要引入：

- `warm`
- `cold`
- `loadCost`
- `latencyTier`

---

## 8. Fallback 规则

### 8.1 能力回退

如果模型不支持：

- native tool calling
- 某类 structured output
- 稳定 streaming

则系统应切换到：

- text-mode tool loop
- 或同画像备选模型

### 8.2 可用性回退

如果模型：

- 未加载
- 加载失败
- runtime 不可达

则进入下一级候选。

### 8.3 资源回退

如果模型：

- 当前资源压力过高
- 已触发本地预算阈值

则应选择较轻量的 fallback。

---

## 9. UI 与配置要求

### 9.1 UI 不直接暴露复杂路由图

普通用户只需要理解：

- 当前主要模型
- 当前模式
- 是否已发生回退

### 9.2 高级配置允许画像绑定

高级设置中可支持：

- `planner -> modelA`
- `coder -> modelB`
- `summarizer -> modelC`

### 9.3 Debug 模式可见完整决策

debug/disclosure 下可展示：

- 本轮使用了哪些模型
- 哪个子任务由哪个模型完成
- 是否发生 fallback

---

## 10. 与多 Agent 的关系

模型路由与多 Agent 编排必须统一设计。

原因：

- SubAgent 不只是“另一个任务”，它通常也意味着另一个模型选择机会
- 如果两者分开设计，后面会出现：
  - agent tree 与 model tree 不一致
  - fallback 难以解释
  - 审计难以追踪

因此建议：

- Main Agent 做总调度
- SubAgent 绑定 `modelProfile`
- RoutingDecision 进入 task metadata

---

## 11. 测试要求

至少覆盖：

1. 按画像选模型
2. 显式模型覆盖
3. 不支持 tool call 时 fallback
4. 模型未加载时 fallback
5. 子任务使用不同模型
6. 路由决策写入 task metadata

---

## 12. 与其他文档关系

配套文档：

- `V1/docs/project-background.v1.zh-CN.md`
- `V1/docs/product-plan.v1.zh-CN.md`
- `V1/docs/services-layer.v1.zh-CN.md`
- `V1/docs/multi-agent-orchestration.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
