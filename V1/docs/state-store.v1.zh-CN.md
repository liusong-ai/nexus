# V1 State Store 规范

---

## 1. 文档目标

本文件定义 V1 的状态管理模型，用于统一：

- AppState
- SessionState
- TaskState
- ReviewState
- ApprovalState
- DebugState

本文件对应 Claude Code 的：

- State & Data Flow
- Custom Store
- AppState
- React Context / Providers

---

## 2. 核心原则

### 2.1 Store 是唯一状态真相

所有 UI 必须从 store 读取状态。

禁止：

- React 组件私自持有业务真相
- 不同 surface 各自维护一份任务状态

### 2.2 事件驱动更新

Store 的变化必须来自：

- 用户意图
- 系统事件
- 持久化恢复

而不是任意组件直接修改对象。

### 2.3 读模型与写模型分离

建议区分：

- 写模型：规范化状态树
- 读模型：selectors / derived views

---

## 3. 顶层状态结构

建议：

```ts
type AppState = {
  runtime: RuntimeState
  session: SessionState
  tasks: TaskIndexState
  messages: MessageState
  review: ReviewState
  approval: ApprovalState
  ui: UIState
  debug: DebugState
}
```

---

## 4. 子状态说明

### 4.1 RuntimeState

包含：

- current surface
- provider status
- workspace identity
- feature flags
- bootstrap status

### 4.2 SessionState

包含：

- active session id
- session list
- session metadata
- session restore status

### 4.3 TaskIndexState

包含：

- task ids
- current task
- task entities
- task tree / parent-child relation

### 4.4 MessageState

包含：

- message entities
- per-session message ids
- streaming status

### 4.5 ReviewState

包含：

- pending review groups
- applied groups
- reverted groups
- current preview target

### 4.6 ApprovalState

包含：

- pending approvals
- resolved approvals
- active approval id

### 4.7 UIState

包含：

- focus target
- palette visibility
- modal stack
- layout mode

### 4.8 DebugState

包含：

- debug enabled
- disclosure open state
- audit trace visibility

---

## 5. Store API

建议最小接口：

```ts
getState()
setState()
dispatch()
subscribe()
select()
```

### 5.1 dispatch 优先

推荐优先使用 action / reducer 形式，而不是任意 `setState`。

### 5.2 select 必须可复用

selectors 是产品逻辑的一部分，不只是 UI 辅助函数。

---

## 6. 状态更新来源

状态更新只能来自以下三类：

1. 用户输入
2. 引擎事件流
3. 恢复与持久化载入

---

## 7. 持久化策略

### 7.1 必须可持久化的状态

- session metadata
- task summary
- review summary
- approval summary

### 7.2 不必须持久化的状态

- UI layout
- transient focus
- animation state

### 7.3 恢复原则

恢复后必须：

- 不制造虚假“Working”
- 不恢复过期审批为 pending
- 正确识别已结束任务

---

## 8. Context Provider 建议

React 层建议只提供少量 provider：

- `AppStateProvider`
- `SessionProvider`
- `ReviewProvider`
- `DebugProvider`

避免“每个子模块一个 provider”的泛滥。

---

## 9. 测试要求

至少覆盖：

1. event -> state update
2. restore -> no fake working state
3. review state transitions
4. approval state transitions
5. selector consistency

---

## 10. 与其他文档关系

配套文档：

- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/terminal-ui-architecture.v1.zh-CN.md`
