# V1 ADR 索引

---

## 1. 文档目标

本文件用于集中记录 V1 的关键架构决策（ADR, Architecture Decision Record）。

它的作用是：

- 防止 V1 在后续实现时偏离最初方向
- 让重要架构选择有明确理由，而不是靠口头记忆
- 给未来拆仓、重构、引入新人时提供统一依据

本文件不是详细 ADR 全文，而是：

- ADR 索引
- 当前状态
- 对应文档
- 是否已冻结

---

## 2. 使用规则

### 2.1 什么决策必须进入 ADR

以下类型的决策必须建 ADR：

- 语言与运行时选择
- 仓库结构与边界
- 事件协议
- 状态机
- 权限 / sandbox / review 模型
- 多模型 / 多 Agent 编排策略
- UI 宿主与状态管理策略

### 2.2 ADR 字段建议

每条 ADR 至少记录：

- `ADR ID`
- `Title`
- `Status`
- `Decision`
- `Why`
- `Consequences`
- `Related Docs`

### 2.3 状态建议

- `Proposed`
- `Accepted`
- `Superseded`
- `Deprecated`

---

## 3. 当前核心 ADR 清单

### ADR-001：V1 采用新项目而不是旧仓原地大重构

- 状态：Accepted
- 决策：
  - V1 作为新项目推进
  - 当前 Nexus 作为参考实现和迁移样本
- 原因：
  - 旧仓结构耦合深
  - V1 需要新的语言、UI、协议边界
- 关联文档：
  - `V1/docs/product-plan.v1.zh-CN.md`
  - `V1/docs/project-background.v1.zh-CN.md`

### ADR-002：V1 采用 TypeScript-first

- 状态：Accepted
- 决策：
  - V1 核心引擎、UI、Bridge、扩展点以 TypeScript 为主
- 原因：
  - 更适合类型治理、事件协议、React/Ink、IDE 集成
- 关联文档：
  - `V1/docs/product-plan.v1.zh-CN.md`

### ADR-003：终端 UI 采用 React + Ink

- 状态：Accepted
- 决策：
  - CLI UI 使用 React + Ink
- 原因：
  - 组件化、状态驱动、键盘模型、可测试性更好
- 关联文档：
  - `V1/docs/terminal-ui-architecture.v1.zh-CN.md`
  - `V1/docs/design-system.v1.zh-CN.md`

### ADR-004：事件协议先于实现

- 状态：Accepted
- 决策：
  - 先冻结事件协议，再实现 QueryEngine / UI
- 原因：
  - 避免 CLI / IDE / Web 各自形成私有语义
- 关联文档：
  - `V1/docs/event-protocol.v1.zh-CN.md`

### ADR-005：任务状态机先于 UI 状态

- 状态：Accepted
- 决策：
  - 先定义任务主状态，再设计渲染层
- 原因：
  - 避免 UI 反推业务状态
- 关联文档：
  - `V1/docs/task-state.v1.zh-CN.md`
  - `V1/docs/state-store.v1.zh-CN.md`

### ADR-006：权限系统 fail-closed

- 状态：Accepted
- 决策：
  - 无法明确判断时默认 ask 或 deny
- 原因：
  - 本地代理系统必须保守
- 关联文档：
  - `V1/docs/permission-model.v1.zh-CN.md`
  - `V1/docs/sandbox-model.v1.zh-CN.md`

### ADR-007：统一 Review changes 语义

- 状态：Accepted
- 决策：
  - patch / snippet / file change / worktree diff 对用户统一为 `Review changes`
- 原因：
  - 防止修改入口分裂
- 关联文档：
  - `V1/docs/review-model.v1.zh-CN.md`
  - `V1/docs/design-system.v1.zh-CN.md`

### ADR-008：多 Agent 以多本地模型协同为特色

- 状态：Accepted
- 决策：
  - V1 的特色能力之一是多个本地大模型驱动的 subagent 协同
- 原因：
  - 现实环境里本地模型能力差异大，单模型万能假设不成立
- 关联文档：
  - `V1/docs/multi-agent-orchestration.v1.zh-CN.md`
  - `V1/docs/project-background.v1.zh-CN.md`

### ADR-009：模型路由按能力画像，而不是只按模型名

- 状态：Proposed
- 决策：
  - 模型调度以 `modelProfile` / capability 为主，而不是硬编码模型名
- 原因：
  - 便于不同本地模型替换、降级和回退
- 关联文档：
  - `V1/docs/model-routing.v1.zh-CN.md`

### ADR-010：State Store 是唯一状态真相

- 状态：Accepted
- 决策：
  - UI 组件不能私自维护业务主状态
- 原因：
  - 避免 surface 漂移和状态不一致
- 关联文档：
  - `V1/docs/state-store.v1.zh-CN.md`

### ADR-011：Bootstrap 统一装配全部运行时能力

- 状态：Accepted
- 决策：
  - CLI / IDE / Web 共用统一 bootstrap 管线
- 原因：
  - 防止多入口各自初始化、各自漂移
- 关联文档：
  - `V1/docs/bootstrap-runtime.v1.zh-CN.md`

### ADR-012：Tool Registry 是唯一工具注册入口

- 状态：Accepted
- 决策：
  - 工具、插件工具、代理工具都必须走统一 registry
- 原因：
  - 便于统一权限、审计、review 和上下文修正
- 关联文档：
  - `V1/docs/tool-system.v1.zh-CN.md`
  - `V1/docs/plugin-sdk.v1.zh-CN.md`

---

## 4. 下一步建议

当前建议先把这些 ADR 的正文逐步补起来：

1. ADR-001
2. ADR-004
3. ADR-006
4. ADR-007
5. ADR-008
6. ADR-009

原因：

- 这几条最容易在实现时被“先做起来再说”破坏
- 也是 V1 与当前 Nexus 最大的区别所在
