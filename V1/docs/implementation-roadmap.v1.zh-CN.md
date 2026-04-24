# V1 开发实施路线图

---

## 1. 文档目标

本文件将 V1 的架构文档转化为可执行的开发顺序与优先级。

它回答：

- 先做什么，后做什么
- 哪些必须冻结后才能开工
- 哪些是 MVP 必须项
- 哪些是首阶段不做或延后做
- 如何把 V1 从文档推进到最小可运行产品

本文件不是产品愿景文档，而是：

- 实施顺序
- 分阶段目标
- 里程碑验收标准

---

## 2. 总体实施原则

### 2.1 先协议，后实现

V1 必须遵守：

1. 先冻结核心协议
2. 再写核心运行时
3. 再接终端 UI
4. 最后接 IDE / 插件 / 多 Agent 强化

### 2.2 先核心引擎，后宿主集成

先保证：

- QueryEngine
- Tool Runtime
- Permission Pipeline
- Review Model
- State Store

是稳定的。

再接：

- CLI
- IDE Bridge
- VS Code

### 2.3 先最小闭环，后功能扩张

首阶段目标不是功能多，而是形成一条可靠的主链路：

```text
input -> query -> tool -> permission -> review -> apply/revert -> complete
```

### 2.4 多本地模型协同是特色，但必须分阶段落地

V1 的重要特色之一是：

- 主 Agent + SubAgent
- 多个本地模型协同工作

但不应在第一周就做复杂远程或分布式编排。

---

## 3. 开工前冻结项（Pre-Implementation Gate）

在开始代码实现前，以下文档视为冻结依据：

- `V1/docs/project-background.v1.zh-CN.md`
- `V1/docs/product-plan.v1.zh-CN.md`
- `V1/docs/design-system.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/model-routing.v1.zh-CN.md`

推荐同步冻结：

- `V1/docs/review-model.v1.zh-CN.md`
- `V1/docs/bootstrap-runtime.v1.zh-CN.md`
- `V1/docs/tool-system.v1.zh-CN.md`

如果这些内容仍在频繁变化，则不要急着启动完整实现。

---

## 4. Phase 0：工程骨架与仓库初始化

### 4.1 目标

建立 V1 的新工程，不做业务功能，只做基础设施。

### 4.2 交付物

- `V1/` 独立工程初始化
- Monorepo workspace 建立
- `apps/cli`
- `packages/types`
- `packages/event-protocol`
- `packages/task-state`
- `packages/query-engine`
- `packages/tool-runtime`
- `packages/permission-pipeline`
- `packages/project-routing`
- `packages/review-model`
- `packages/services`
- `packages/design-system`

### 4.3 必做事项

1. TypeScript strict 全开
2. lint / format / test 基础链路
3. workspace script
4. 包边界和路径别名
5. CI 最小空跑能力

### 4.4 不做事项

- 不做业务功能
- 不做 UI 细节
- 不接任何 IDE

### 4.5 完成标准

- 所有包能被编译
- 基础测试链路能跑
- 依赖方向正确

### 4.6 当前进度

- 已完成
- `V1/` Monorepo 骨架已建立
- `apps/cli` 与核心 `packages/*` 目录已创建
- 根 workspace 与 TypeScript project references 已接通

---

## 5. Phase 1：核心协议代码化

### 5.1 目标

把文档协议变成真正的 TS 契约。

### 5.2 开发顺序

1. `packages/types`
2. `packages/event-protocol`
3. `packages/task-state`
4. `packages/permission-pipeline` 中的决策模型
5. `packages/review-model`
6. `packages/project-routing`
7. `model routing` 相关类型

### 5.3 交付物

- `QueryEvent` 类型
- task state transition 函数
- permission request / resolve model
- review change / review group model
- project identity types
- model profile / routing decision types

### 5.4 验收标准

- 有 TS 类型
- 有 schema / guards
- 有基础单元测试
- 与文档一致

### 5.5 当前进度

- 进行中
- 已完成第一批契约代码：
  - `types`
  - `event-protocol`
  - `task-state`
  - `permission-pipeline`
  - `review-model`
  - `project-routing`
  - `model-routing`
  - `tool-runtime`
- 尚未完成：
  - 最小测试
  - schema guards 的系统化实现

---

## 6. Phase 2：Runtime 最小闭环

### 6.1 目标

构建 V1 的最小可运行核心。

### 6.2 开发顺序

1. `bootstrap-runtime`
2. `services-layer`
3. `tool-system`
4. `query-engine`

### 6.3 最小能力要求

- 输入一条 query
- 组装上下文
- 发起模型请求
- 识别工具调用
- 走权限决策
- 执行工具
- 发出事件流
- 生成 review changes

### 6.4 完成标准

- 无 UI 的情况下可以跑通完整主链路
- 可输出结构化事件
- 可进入审批
- 可进入 review

### 6.5 当前进度

- 已启动
- `services-layer` 已建立模型接入契约与 runtime registry 雏形
- 已补 runtime 配置文档对应的数据结构和 starter config
- 已补 OpenAI-compatible / LM Studio adapter skeleton
- 已补 runtime diagnostics：
  - 模型列表获取
  - runtime probe
  - 错误分类
- `bootstrap-runtime` 已建立 kernel / doctor contract
- `query-engine` 已能消费 routing + bootstrap + services 的最小主链路
- CLI 已具备 `doctor / models / ping` 与配置读取入口
- 首轮 `tsc -b` 已通过
- CLI 首轮真实执行已完成，当前外部阻塞点已收敛为“本地 runtime 未连通”
- V1 本地开发命令已收敛到 Bun：
  - `bun run doctor`
  - `bun run models`
  - `bun run ping`
  - `bun run tui`
- 已补迁移期兼容路径：
  - 可从 `V1/config/runtime.json` 读取
  - 可从旧 `config/nexus.yaml` 的 backend 配置回退导入
- `tool-runtime` 已进入第一版真实执行链：
  - tool registry
  - permission request
  - permission decision
  - tool execute
  - execution report
- `permission-pipeline` 已进入第一版真实策略层：
  - `readonly`
  - `interactive`
  - `auto`
  - `custom`
  - override key / scope 语义
  - approval timeout 语义
  - TUI 已暴露 `once / task / session / workspace` allow scope 动作
- `query-engine` 已进入第一版 Agent 底层闭环：
  - `/tool ...` 解析
  - `tool.call`
  - `permission.request / resolved`
  - `tool.result`
  - `review.changes`
  - 第一版模型输出内 `/tool ...` 检测
  - 第一版多轮 tool loop（有限轮次）
- 已补第一批真实文件工具：
  - `file.read`
  - `file.write`
- 已补第二批真实工具：
  - `file.str_replace`
  - `shell.run`
- 已补第三批真实工具：
  - `workspace.list`
  - `file.grep`
- `review-model` 已进入第一版工作流实现：
  - `applyReviewGroup()`
  - `revertReviewGroup()`
  - 新文件删除型回滚
  - 旧文件内容恢复型回滚（需有 pre-change content）
  - 单项 review apply / revert 后保留剩余项继续审阅
- TUI review 已进入第一版逐项审阅：
  - `j / k` 选择 review item
  - `a / r` 处理选中项
  - `A / R` 处理整个 review group
- CLI 已具备 `run` 入口用于无 TUI 的底层链路验证
- 尚未完成：
  - 完整 capability probe
  - MLX runtime adapter
  - `model-routing` 运行时 fallback 与 availability 检测

---

## 7. Phase 3：State Store 与终端 MVP

### 7.1 目标

让 V1 第一个可用产品形态出现在终端中。

### 7.2 开发顺序

1. `state-store`
2. `terminal-ui-architecture`
3. `design-system` token 映射到终端
4. MainLayout
5. Composer
6. Messages
7. Task strip
8. Review changes
9. Approval flow

### 7.3 MVP 必须具备

- 发送输入
- 接收流式消息
- 显示任务状态
- 请求审批
- 审阅修改
- apply / revert

### 7.4 完成标准

- 可以独立作为第一个用户入口使用
- 不是日志控制台，而是产品化终端 UI

### 7.5 当前进度

- **已完成（Phase 3 全部完成）**
- `state-store` 完整实现：
  - `AppState` / `SessionState` / `TaskStateSnapshot` / `ReviewState` / `ApprovalState`
  - `ToolCallEntry` — 工具调用状态追踪
  - `ActivityEntry` / `activityLog` — 滚动事件日志（最多 30 条）
  - `SubtaskState` — 多 Agent 子任务状态，已接入 TUI 可视化
  - 基于 `QueryEvent` 的完整 reducer
- TUI 全部屏幕组件完成（共 10 个）：
  - `TopBar` — NEXUS 标题栏、版本、项目路径、模型 ID、任务状态、会话 ID
  - `BottomBar` — 上下文自适应快捷键提示 + **ctx 进度条**（█░ 色彩编码）
  - `Prompt` — 模式色彩（chat/plan/agent）、流式状态
  - `IdleScreen` — ASCII 欢迎界面 + 快速命令
  - `MessagesPane` — 用户/助手消息 + ToolCard 工具调用卡片
  - `PermissionGate` — 权限审批双边框弹窗（Y/T/S/W/N）
  - `ReviewPane` — 文件列表 + diff 预览（j/k 导航，a/r/A/R 应用）
  - `ActivityStrip` — 任务运行时实时显示最近活动条目
  - `SubtaskStrip` — 子 Agent 运行状态（◌ 运行 / ✓ 完成 / ✗ 失败）
  - `HelpPane` — `/help` 快捷键参考面板（任意键关闭）
- 模式切换全部接通：`/chat` `/plan` `/agent` `/help` `/clear` 斜线命令
- model ID 动态显示，runtimeLabel 从实际路由取值
- BottomBar ctx 进度条：用实际消息字符数估算，三色（accent/warn/danger）
- Phase 3 完成标准全部达到

---

## 11. 当前剩余高优先级任务

### 11.1 第一优先级（已完成）

1. ~~`query-engine` 多轮 tool loop~~ — 已完成
   - tool loop maxRounds 按 mode 动态调整（agent=8, 其余=5）
   - 工具失败/权限拒绝/工具不存在时，将错误上下文回传给模型（`role: "tool"`），继续对话而非直接终止
   - 只有达到 maxRounds 上限时才发出最终 `task.failed`
2. ~~`tool-runtime` 继续扩展真实工具~~ — 已完成
   - `file.read` / `file.write` / `file.str_replace` / `file.grep`
   - `workspace.list` / `workspace.describe` / `workspace.write-note`
   - `shell.run`
3. ~~`permission-pipeline` scoped approval 的 UI 动作~~ — 已完成（Y/T/S/W/N）
4. ~~`review-model` multi-item apply / revert~~ — 已完成（单项 a/r，全组 A/R）
5. ~~`review-model` diff preview~~ — 已完成（ReviewPane 12行 diff 预览）

### 11.2 第二优先级（已完成）

1. ~~`services-layer` Ollama adapter~~ — 已完成
   - 实现 `createOllamaAdapter()`，使用 Ollama 原生 `/api/chat` + `/api/tags`
   - `listRuntimeModels` 对 Ollama 使用 `/api/tags`，其余使用 `/v1/models`
   - 已在 CLI 注册
2. ~~`services-layer` MLX adapter~~ — 已完成
   - `createMLXAdapter()` 复用 OpenAI-compat 网关，覆盖 probe capabilities
   - 已在 CLI 注册
3. ~~`model-routing` 接配置、fallback 与 runtime availability~~ — 已完成
   - `selectBestRouting()` 按 default → 其余顺序探测可用 runtime
   - 探测结果缓存 30 秒，失败自动 fallback，`fallbackFrom` 记录来源
4. ~~`state-store` 扩 activity/debug/subtask~~ — 已完成
   - `ActivityEntry` / `activityLog`（max 30）追踪任务与工具事件
   - `SubtaskState` 类型就绪（供多 Agent 阶段使用）
   - `ActivityStrip` TUI 组件实时展示最近 2 条活动

### 11.3 第三优先级

1. ~~multi-agent 最小版~~ — 已完成（最小闭环）
   - `agent.delegate` 工具：主 Agent 可将子任务派给子 Agent
   - 子引擎隔离 tool registry（不含 `agent.delegate`，防止递归）
   - 子引擎运行在 `policyMode: "auto"`，支持指定模型
2. ~~TUI 子任务可视化（SubtaskState → TUI 展示）~~ — 已完成
   - `SubtaskStrip` 组件：◌ running / ✓ completed / ✗ failed
   - `agent.delegate` handler 通过 store.setState 直接更新 subtasks
3. ~~ctx 进度条~~ — 已完成（BottomBar 字符数估算 + 三色 █░ 进度条）
4. ~~上下文自动压缩~~ — 已完成
   - 80% 阈值触发，LLM 摘要旧消息，保留 system + 最近 4 条
   - 失败时回退到静态截断提示
5. ~~工具循环检测~~ — 已完成
   - 指纹（toolName + 排序 JSON args）追踪重复调用
   - 检测到重复时注入 `[loop-detected]` 强制终止循环
6. ~~System prompt 强化~~ — 已完成
   - CRITICAL RULES 三条（不重复调用、结果到手即回答、单次一个工具）
   - 每轮动态更新剩余轮次提示
7. ~~CLI 工具链完善~~ — 已完成
   - `nexus init` 交互式首次配置向导（选择 runtime → 配置 → probe → 选模型 → 写 config）
   - `nexus --help` / `nexus help` / `nexus -h` 命令
   - 系统命令注册：`~/.local/bin/nexus` 
   - 用户级配置：`~/.config/nexus-v1/runtime.json` 搜索路径
   - 无配置时友好提示引导 `nexus init`
8. ~~打包与分发~~ — 已完成
   - `bun run bundle` → `bin/nexus` 独立二进制（~61MB，macOS arm64）
   - `bun run install-local` → 一键编译安装到 `~/.local/bin/nexus`
   - `stubs/react-devtools-core` workspace 包解决 ink 开发依赖打包问题

### 11.4 当前剩余

1. ~~**IDE bridge / VS Code adapter skeleton** — Phase 5~~ — 已完成
   - `apps/api` Bun HTTP 服务器，暴露 REST+SSE 端点（`/v1/nexus/chat|agent|plan|cancel|approve|review/apply|revert`）
   - VS Code extension `media/main.js` 新增 `handleV1QueryEvent()` 适配器，处理 `version:"v1"` 事件格式
   - `bun run serve` 启动 bridge（默认 `http://localhost:7860`）
2. **model-routing 深化** — 能力画像绑定（planner/coder/summarizer → 特定 runtime/model）
3. **真实环境测试** — Ollama 与 MLX adapter 需在真实服务器上验证

---

## 8. Phase 4：多本地模型 + SubAgent 最小版

### 8.1 目标

落地 V1 的关键特色能力：

- 多个本地模型协同
- 主 Agent + SubAgent

### 8.2 开发顺序

1. ~~model capability probe~~ — 完成（probe + 30s cache）
2. model profile binding — 待完善（planner/coder/summarizer 画像绑定）
3. ~~routing decision engine~~ — 完成（`selectBestRouting` + fallback）
4. ~~single subagent delegation~~ — 完成（`agent.delegate` 工具）
5. ~~structured result collection~~ — 完成（子 Agent 文本结果回传给父 Agent）
6. fallback / degrade — 部分完成（runtime 不可用时降级到下一个）

### 8.3 首阶段要求

- ~~至少支持 2 个本地模型~~ — 已支持（LM Studio / Ollama / MLX 可同时配置）
- ~~至少支持 1 个 Main Agent + 1 个 SubAgent~~ — 已支持（`agent.delegate`）
- 子任务能按画像路由到不同模型 — 部分（支持按 model ID 指定，画像匹配待完善）
- ~~子任务结果可结构化回收~~ — 已支持（文本结果注入父对话）

### 8.4 首阶段不做

- 远程分布式 Agent
- 大规模 agent pool
- 跨机器协同

### 8.5 完成标准

- ~~单任务可由多个本地模型协同完成~~ — 最小闭环已通
- 回退路径稳定 — 基本完成，仍需实测
- ~~模型不可用时可降级~~ — 已实现（`selectBestRouting` fallback）

### 8.6 当前进度

- **已进入 Phase 4 最小可用状态（v1.3.0 里程碑）**
- multi-agent 最小闭环完成：`agent.delegate` 工具 + 子任务 TUI 可视化
- 下一步：将模型画像（profile）与具体 runtime binding 挂钩，使主 Agent 可按 profile 而非 modelId 调度子 Agent

---

## 9. Phase 5：IDE Bridge / VS Code 接入

### 9.1 目标

让 V1 核心引擎通过 bridge 暴露给 IDE，而不是把业务逻辑塞进扩展。

### 9.2 开发顺序

1. bridge protocol
2. event streaming to IDE
3. review actions over bridge
4. approval actions over bridge
5. VS Code minimal extension

### 9.3 首个 IDE 版本建议能力

- ask about selection
- explain / refactor / fix
- diagnostics quick fix
- review changes

### 9.4 完成标准

- IDE 是 adapter，不是第二套业务引擎

---

## 10. Phase 6：增强层

### 10.1 内容

- plugin sdk
- sandbox 强化
- debug / disclosure
- history / search / pin
- Web surface
- analytics / audit 深化

### 10.2 说明

这些内容重要，但不应先于核心主链路。

---

## 11. 优先级总表

### P0：写代码前必须冻结

- project background
- product plan
- design system
- event protocol
- task state
- permission model
- model routing
- review model

### P1：第一阶段必须实现

- bootstrap runtime
- tool system
- services layer
- query engine
- state store
- terminal MVP

### P2：第二阶段重点

- subagent + multi-local-model
- IDE bridge
- VS Code adapter

### P3：后续增强

- plugin sdk
- sandbox 深化
- multi-agent 强化
- Web UI

---

## 12. 推荐开发周节奏

### Week 1

- 初始化 `V1/` Monorepo
- 搭 `types`
- 搭 `event-protocol`
- 搭 `task-state`
- 搭 `permission-model` 的类型与测试
- 搭 `model-routing` 的类型与测试

### Week 2

- 做 `bootstrap-runtime`
- 做 `services-layer`
- 做 `tool-system`
- 做 `query-engine` 最小闭环

### Week 3

- 做 `state-store`
- 做 React + Ink 终端 UI
- 接 review / approval 主链路

### Week 4

- 做多本地模型路由
- 做单 SubAgent 协同
- 做 fallback / degrade

### Week 5+

- IDE Bridge
- VS Code 最小接入
- 增强项

---

## 13. 实施红线

以下行为应视为违反 V1 路线：

- 未冻结协议就大规模写 UI
- 把 QueryEngine 逻辑塞到 React 组件中
- 把工具执行直接塞进扩展宿主
- 把 review 语义拆成多个并行入口
- 把多模型协同退化成“只是一个模型下拉框”

---

## 14. 当前建议

如果下一步正式开工，最推荐的实际起点是：

1. 初始化 `V1/` 工程
2. 先做 `types + event-protocol + task-state + permission-model + model-routing`
3. 再进入 runtime 最小闭环

这是最不容易返工的顺序，也是最符合当前文档体系的顺序。
