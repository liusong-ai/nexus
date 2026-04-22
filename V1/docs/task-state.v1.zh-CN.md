# V1 任务状态机规范

---

## 1. 文档目标

本文件定义 V1 的统一任务状态机，用于约束：

- QueryEngine 如何表达任务生命周期
- CLI / IDE / Web 如何一致显示任务状态
- cancel / retry / rollback / approval 如何进入同一条状态流
- 回放、审计、测试如何断言任务行为

任务状态机是 V1 的核心之一。

如果没有统一任务状态机，系统就会再次退化为：

- UI 各自猜测“现在在做什么”
- 工具事件和任务状态混在一起
- cancel / approval / review 互相打架

---

## 2. 设计原则

### 2.1 任务优先于消息

消息只是任务的一种输出。

任务才是系统级对象，至少应描述：

- 它为什么被创建
- 当前处于哪个阶段
- 是否等待用户
- 是否产生了可审阅修改
- 是否完成、失败或取消

### 2.2 单任务单主状态

任一时刻，一个任务只能有一个主状态。

允许同时存在辅助标签，如：

- `hasReviewChanges`
- `hasPendingApproval`
- `hasWarnings`

但这些不是主状态。

### 2.3 所有关键转移都要可解释

任务状态迁移必须能回答：

- 为什么进入这个状态
- 谁触发的
- 是否可恢复
- 下一步是什么

### 2.4 任务状态与 UI 解耦

状态机不应包含：

- `showSpinner`
- `collapsed`
- `expanded`
- `renderAsCard`

这些是 UI 行为，不是任务状态。

---

## 3. 状态模型总览

### 3.1 主状态集合

V1 规定以下主状态：

1. `pending`
2. `classifying`
3. `planning`
4. `inspecting`
5. `acting`
6. `editing`
7. `waiting_approval`
8. `reviewing`
9. `completed`
10. `cancelled`
11. `failed`

### 3.2 状态含义

| 状态 | 含义 |
|---|---|
| `pending` | 任务刚创建，尚未开始处理 |
| `classifying` | 正在识别问题类型、策略、模式 |
| `planning` | 正在拆解步骤或构造执行计划 |
| `inspecting` | 正在读取项目、文件、上下文、索引等信息 |
| `acting` | 正在执行只读或一般工具行为 |
| `editing` | 正在产生可变更的代码或文件副作用 |
| `waiting_approval` | 正在等待用户或策略审批 |
| `reviewing` | 已生成变更，等待审阅/应用/回滚 |
| `completed` | 任务正常完成 |
| `cancelled` | 任务被主动取消 |
| `failed` | 任务失败且未恢复 |

---

## 4. 状态转移规则

### 4.1 标准主路径

典型路径：

```text
pending
-> classifying
-> planning
-> inspecting
-> acting
-> editing (optional)
-> reviewing (optional)
-> completed
```

### 4.2 允许跳过的状态

并不是所有任务都必须经过所有状态。

例如：

- 简单问答：
  `pending -> classifying -> acting -> completed`
- 仓库分析：
  `pending -> classifying -> inspecting -> acting -> completed`
- 代码修改：
  `pending -> classifying -> planning -> inspecting -> editing -> reviewing -> completed`

### 4.3 审批路径

当工具触发高风险动作时：

```text
acting or editing
-> waiting_approval
-> acting or editing
```

要求：

- 返回时必须回到原逻辑阶段
- 不允许因为审批而丢失上下文

### 4.4 取消路径

允许从以下状态取消：

- `classifying`
- `planning`
- `inspecting`
- `acting`
- `editing`
- `waiting_approval`
- `reviewing`

取消后统一进入：

```text
cancelled
```

### 4.5 失败路径

任一活跃状态遇到不可恢复错误时，进入：

```text
failed
```

如错误可恢复，允许：

- 留在原状态并附带 warning
- 或转回较早状态重新执行

---

## 5. 状态附加元数据

每个任务状态事件必须至少包含：

```json
{
  "state": "inspecting",
  "summary": "Reading project files",
  "reason": "repository-preflight",
  "startedAt": "2026-04-22T10:00:00.000Z"
}
```

推荐附加字段：

| 字段 | 说明 |
|---|---|
| `summary` | 当前动作摘要 |
| `reason` | 进入该状态的原因 |
| `resumeHint` | 若可恢复，提示从哪里继续 |
| `isBlocking` | 是否阻塞用户继续 |
| `hasReviewChanges` | 是否已产出修改 |
| `approvalRequestId` | 等待审批时关联的请求 |
| `warningCount` | 当前状态下的非致命警告数 |

---

## 6. 各状态的行为约束

### 6.1 `pending`

允许：

- 初始化上下文
- 分配 taskId

禁止：

- 发起工具调用
- 输出“正在工作”类 UI 语义

### 6.2 `classifying`

允许：

- 识别问题类型
- 决定是否进入 planning
- 决定是否触发仓库级 preflight

禁止：

- 直接写文件

### 6.3 `planning`

允许：

- 生成步骤
- 构造执行策略

禁止：

- 伪装成已经执行了工具

### 6.4 `inspecting`

允许：

- 读文件
- 查索引
- 看 git 状态
- 查看项目结构

禁止：

- 产生写入副作用

### 6.5 `acting`

允许：

- 执行非写入工具
- 执行安全等级足够低的只读命令

### 6.6 `editing`

允许：

- write / patch / replace / shell edit
- 形成变更集

要求：

- 必须伴随 review metadata
- 必须可回滚或可拒绝

### 6.7 `waiting_approval`

要求：

- 必须阻塞对应高风险执行
- 必须有超时、取消或 resolve 路径

禁止：

- 在未 resolve 时继续执行高风险动作

### 6.8 `reviewing`

表示：

- 任务已形成可审阅修改
- 正在等待 apply / revert / accept / reject

允许：

- 继续产生 review 辅助信息

禁止：

- 未经明确动作继续隐式修改文件

### 6.9 终态

终态包括：

- `completed`
- `cancelled`
- `failed`

终态后：

- 不得再进入活跃状态
- 若要重做，必须创建新任务或显式 `retry` 分支

---

## 7. Retry / Resume 语义

### 7.1 Retry

`retry` 是新任务，不是原任务状态倒退。

也就是说：

- 原任务仍保留为 `failed`
- 新任务关联 `retryOf: <taskId>`

### 7.2 Resume

`resume` 仅适用于：

- `waiting_approval`
- 某些可恢复的 `failed`
- 某些中断后的 `reviewing`

resume 要求：

- 原上下文可恢复
- 工具副作用未进入不一致状态

### 7.3 Rollback

rollback 不是主状态，而是 review 流中的动作。

rollback 后：

- 若任务仍继续，则回到 `reviewing`
- 若任务完成拒绝修改，则可直接 `completed`

---

## 8. UI 映射建议

### 8.1 主状态词映射

推荐 UI 映射：

| 状态 | 默认展示词 |
|---|---|
| `pending` | Preparing |
| `classifying` | Thinking |
| `planning` | Planning |
| `inspecting` | Working |
| `acting` | Working |
| `editing` | Editing |
| `waiting_approval` | Waiting approval |
| `reviewing` | Review changes |
| `completed` | Completed |
| `cancelled` | Cancelled |
| `failed` | Failed |

### 8.2 UI 不应做的事

UI 不应：

- 根据工具名自行决定进入 `editing`
- 用“有 message delta”就判断任务在 `acting`
- 因为 spinner 在转就认定任务未完成

---

## 9. 事件与状态关系

状态机是主线，事件是血液。

要求：

- `task.state` 负责表达生命周期
- `tool.*` 负责表达动作细节
- `review.*` 负责表达修改审阅语义
- `permission.*` 负责表达审批流

换句话说：

- 不允许用 `tool.call(read_file)` 替代 `task.state(inspecting)`
- 不允许用 `tool.call(write_file)` 替代 `task.state(editing)`

---

## 10. 测试要求

任务状态机至少需要覆盖以下测试：

1. 正常问答路径
2. 仓库分析路径
3. 带 planning 的任务路径
4. 带审批的任务路径
5. editing -> reviewing 路径
6. cancel during approval
7. cancel during command execution
8. failed -> retry
9. review reject / revert

---

## 11. 与其他文档关系

本文件配套使用：

- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/design-system.v1.zh-CN.md`

职责划分：

- 事件协议定义“发什么”
- 状态机定义“怎么流转”
- 权限模型定义“什么时候停下来 ask / deny / allow”
