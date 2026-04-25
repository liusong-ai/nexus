# V1 开发实施路线图

> **文档维护说明：** 每个 Phase 完成后更新对应状态与进度记录。下一步优先级计划维护在第 11 节。

---

## 1. 文档目标

本文件将 V1 的架构设计转化为可执行的开发顺序与优先级。

回答：
- 先做什么，后做什么
- 哪些是 MVP 必须项，哪些延后
- 每个阶段的验收标准
- 当前处于哪个阶段，下一步做什么

---

## 2. 总体实施原则

1. **先协议，后实现** — 核心数据结构冻结后再写运行时，运行时稳定后再接 UI
2. **先核心引擎，后宿主集成** — QueryEngine / Tool Runtime / Permission / Review 稳定，再接 CLI / IDE / Web
3. **先最小闭环，后功能扩张** — 主链路：`input → query → tool → permission → review → apply/revert → complete`
4. **多本地模型协同分阶段** — 先单模型，再 SubAgent，再 profile routing，不跳过
5. **IDE 是 adapter，不是引擎** — 业务逻辑全在 `apps/api`，扩展只做事件渲染与 UI 交互

---

## 3. 架构冻结基线

以下文档在 Phase 0 阶段已冻结，是当前实现的设计依据：

| 文档 | 状态 |
|------|------|
| `project-background.v1.zh-CN.md` | ✅ 冻结 |
| `product-plan.v1.zh-CN.md` | ✅ 冻结 |
| `design-system.v1.zh-CN.md` | ✅ 冻结 |
| `event-protocol.v1.zh-CN.md` | ✅ 冻结 |
| `task-state.v1.zh-CN.md` | ✅ 冻结 |
| `permission-model.v1.zh-CN.md` | ✅ 冻结 |
| `model-routing.v1.zh-CN.md` | ✅ 冻结 |
| `review-model.v1.zh-CN.md` | ✅ 冻结 |
| `bootstrap-runtime.v1.zh-CN.md` | ✅ 冻结 |
| `tool-system.v1.zh-CN.md` | ✅ 冻结 |

---

## 4. Phase 0：工程骨架与仓库初始化 ✅ 已完成

**目标：** 建立 V1 新工程，不做业务功能，只做基础设施。

**交付物（已完成）：**
- 独立 Monorepo（已提升为仓库根目录），Bun workspace，TypeScript strict 全开
- 包骨架：`apps/cli` + 所有 `packages/*`（types / event-protocol / task-state / query-engine / tool-runtime / permission-pipeline / project-routing / review-model / services / design-system / bootstrap-runtime / model-routing / state-store）
- 根 workspace 与 TypeScript project references 全部接通
- `bun run build / tui / doctor / models / ping` 等开发命令

---

## 5. Phase 1：核心协议代码化 ✅ 已完成

**目标：** 把架构文档转化为真正的 TS 类型约束。

**交付物（已完成）：**
- `QueryEvent` 完整类型体系（version:"v1" + 25 种事件类型）
- Task lifecycle state machine（created → running → completed/failed/cancelled）
- Permission request/resolution model（once/task/session/workspace scope）
- Review change/group model（file_change 类型，apply/revert 语义）
- Model profile / routing decision types（planner/coder/summarizer/inspector/fast-checker/fallback-general）
- Project identity types

**未完成项：**
- ~~schema guards 系统化实现~~ — 延后至 Phase 6 测试体系建设
- ~~单元测试覆盖~~ — 延后至 Phase 6 测试体系建设

---

## 6. Phase 2：Runtime 最小闭环 ✅ 已完成

**目标：** 无 UI 情况下跑通完整主链路，可输出结构化事件。

**交付物（已完成）：**

**services 层：**
- `RuntimeRegistry` + 四种 adapter：LM Studio / openai-compatible / Ollama（原生 `/api/chat`） / MLX
- `createGatewayMap` / `listRuntimeModels` / `probeRuntimeModel`
- 真实 SSE 流式实现（stream:true，5 分钟 AbortController 超时）
- `makeThinkFilter()` — Qwen3/DeepSeek-R1 思维链过滤状态机
- 配置搜索路径：`$NEXUS_V1_RUNTIME_CONFIG` → `~/.config/nexus-v1/runtime.json` → `config/runtime.json` → legacy `nexus.yaml`

**query-engine：**
- 完整多轮 tool loop（chat=8轮, plan=10轮, agent=12轮）
- 工具调用解析：`/tool name {...}` 文本格式
- 工具失败/权限拒绝/不存在时 `role:"user"` 注入继续对话，不直接终止
- 工具结果格式：`role:"user"` + `[tool-result: toolname]` 前缀（兼容本地模型）
- 循环检测：指纹追踪（toolName + 排序 JSON args），重复时注入 `[loop-detected]`，最多 3 次免费 refund
- 上下文自动压缩（80% 阈值，LLM 摘要旧消息，保留 system + 最近 4 条）
- 每轮动态注入剩余轮次提示

**tool-runtime（8 个内置工具）：**
- `workspace.describe` / `workspace.list`
- `file.read` / `file.write` / `file.str_replace` / `file.grep`
- `shell.run`
- `workspace.write-note`

**permission-pipeline：**
- readonly / interactive / auto / custom 四种策略
- override key / scope 语义，approval timeout（默认 30s）

**review-model：**
- `applyReviewGroup()` / `revertReviewGroup()`
- 单项 apply/revert 后保留剩余项继续审阅
- 新文件删除型回滚，旧文件 beforeText 恢复型回滚

---

## 7. Phase 3：State Store 与终端 MVP ✅ 已完成

**目标：** V1 第一个可用产品形态出现在终端中。

**交付物（已完成）：**

**state-store：**
- `AppState` / `SessionState` / `TaskStateSnapshot` / `ReviewState` / `ApprovalState`
- `ToolCallEntry` — 工具调用状态追踪
- `ActivityEntry` / `activityLog`（max 30）
- `SubtaskState` — 多 Agent 子任务状态
- 基于 `QueryEvent` 的完整 reducer

**TUI（10 个屏幕组件）：**
- `TopBar` — NEXUS 标题栏 + 版本 + 项目路径 + 模型 ID + 任务状态 + 会话 ID
- `BottomBar` — 上下文自适应快捷键提示 + ctx 进度条（█░ 三色）
- `Prompt` — 模式色彩（chat 青 / plan 黄 / agent 绿）+ 流式状态 + 光标闪烁动画
- `IdleScreen` — ASCII NEXUS logo + 快速命令格
- `MessagesPane` — 用户/助手消息气泡 + ToolCard（spinner 动画）
- `PermissionGate` — 双边框审批弹窗（Y/T/S/W/N）
- `ReviewPane` — 文件列表 + diff 预览（j/k 导航，a/r/A/R 应用）
- `ActivityStrip` — 实时活动条目（最近 2 条 + spinner 动画）
- `SubtaskStrip` — 子 Agent 状态（◌ running / ✓ completed / ✗ failed）
- `HelpPane` — `/help` 快捷键面板（任意键关闭）

**附加功能：**
- TUI 动画：`useSpinner(active)` + `useBlink(active)` hook
- 主题系统：midnight / nord / ember / smoke，`/theme` 命令切换，ES module 实时绑定
- Esc 中断：`generator.return()` 优雅终止流式 AsyncGenerator
- `nexus init` 交互式配置向导
- `bun run bundle` → `bin/nexus` 独立二进制（macOS arm64，~61MB）
- CRITICAL RULES system prompt：防重复调工具、结果到手即回答、单次一个工具

---

## 8. Phase 4：多本地模型 + SubAgent ✅ 已完成

**目标：** 落地 V1 关键特色：主 Agent + SubAgent 多本地模型协同。

**交付物（已完成）：**

**multi-agent：**
- `agent.delegate` 工具：主 Agent 可将子任务派给子 Agent，支持指定 `model` 或 `profile`
- 子引擎隔离 tool registry（不含 `agent.delegate`，防递归）
- 子引擎运行在 `policyMode:"auto"`（不打断主 Agent 审批流程）
- 子任务结果（文本）注入父 Agent 对话

**model routing：**
- `selectBestRouting()` — 按 default → 其余顺序探测可用 runtime，30s 缓存
- `selectProfileRouting(profile)` — 从 runtime.json `profiles` 读取 profile binding，reachable 验证后使用
- `modeToProfile()` — plan → planner，agent → coder，chat → fallback-general
- `RuntimeConfigDocument.profiles` — 可配置 planner/coder/summarizer → `{runtimeId, modelId}`
- `onSubmit()` 和 API bridge 均按 mode 自动选择 profile routing

**SubtaskStrip TUI：**
- 实时显示子 Agent 运行状态，`store.setState` 驱动

---

## 9. Phase 5：IDE Bridge / VS Code 接入 ✅ 已完成

**目标：** 让 V1 核心引擎通过 HTTP bridge 暴露给 IDE，扩展只做渲染与交互。

**交付物（已完成）：**

**`apps/api`（Bun HTTP 服务器，`bun run serve`，默认 port 7860）：**

| 端点 | 说明 |
|------|------|
| `GET /v1/health` | 版本 + 运行时配置健康检查 |
| `GET /v1/models` | 列出所有配置 runtime 的可用模型 |
| `GET /v1/nexus/probe` | 探测各 runtime 模型可达性 |
| `GET /v1/projects/health` | 旧版扩展兼容端点 |
| `POST /v1/nexus/chat` | SSE 流，OpenAI delta 格式（兼容旧扩展） |
| `POST /v1/nexus/agent` | SSE 流，V1 QueryEvent 格式 |
| `POST /v1/nexus/plan` | SSE 流，V1 QueryEvent 格式 |
| `POST /v1/nexus/cancel` | 中止当前任务 |
| `POST /v1/nexus/approve` | 批准/拒绝待审批工具调用 |
| `POST /v1/nexus/review/apply` | 应用最近一次 review 文件变更 |
| `POST /v1/nexus/review/revert` | 撤销最近一次 review 文件变更 |

- `workspace_root` 从请求体读取，每请求创建独立 kernel，工具操作限制在该目录内
- `require_approval:true` → interactive 策略，等待 `/approve`；否则 auto
- 全响应附加 CORS 头

**VS Code extension `media/main.js`：**
- 新增 `handleV1QueryEvent(event)` — 检测 `event.version === "v1"` 后分发
- `message.delta` → 助手文本追加；`permission.request` → 审批卡；`review.changes` → 变更集面板；`tool.call/result` → 活动条；`task.*` → 生命周期；`system.error` → 错误气泡
- 旧 Python Nexus 事件格式保持完整向后兼容

---

## 10. Phase 6：增强层 📋 当前阶段

**目标：** 在已有稳定内核与 IDE bridge 基础上，补强产品可用性、安全性与可扩展性。

### 10.0 多轮对话上下文（紧急修复）

| 任务 | 优先级 | 状态 |
|------|--------|------|
| **多轮对话历史传递**：`QueryRunInput` 新增 `history` 字段；`engine.run()` 将历史插入 conversation；`onSubmit` 从 state.messages 提取并传入，使模型在整个会话内保持完整上下文 | **P0-CRITICAL** | ✅ 已完成 |

### 10.1 会话持久化

| 任务 | 优先级 | 状态 |
|------|--------|------|
| TUI 会话保存：对话历史写入 `~/.local/share/nexus-v1/sessions/` | P0 | ✅ 已完成 |
| TUI 会话恢复：启动时读取最近会话，`/sessions` 命令列出历史 | P0 | ✅ 已完成 |
| API bridge 会话 ID 透传：`X-Session-Id` header 跨请求复用上下文 | P1 | 📋 待做 |

### 10.2 VS Code 扩展深化（V1 QueryEvent 完整渲染）

| 任务 | 优先级 | 状态 |
|------|--------|------|
| Agent/Plan 模式活动条渲染：tool.call → 工具卡片，task.state → 状态徽章 | P0 | 📋 待做 |
| 审批卡 V1 适配：基于 `permission.request` requestId 的完整审批 UI | P0 | 📋 待做 |
| 变更集面板深化：diff 预览 + per-file apply/revert + "Accept all" 调用 `/review/apply` | P1 | 📋 待做 |
| 连接状态指示：bridge 可达/不可达的 UI 状态 | P1 | 📋 待做 |

### 10.3 Shell 沙箱强化

| 任务 | 优先级 | 状态 |
|------|--------|------|
| `shell.run` 命令三层分类：只读层（ls/cat/grep）/ 构建层（需审批）/ 高危层（明确拒绝） | P0 | 📋 待做 |
| 命令审批 UI：高危命令执行前展示完整命令，Y/N 审批 | P0 | 📋 待做 |
| workspace-bound 强制：shell 命令 cwd 限制在 workspaceRoot 内 | P1 | 📋 待做 |

### 10.4 Debug / Disclosure 模式

| 任务 | 优先级 | 状态 |
|------|--------|------|
| TUI `--debug` 启动参数：展开所有工具事件详情，显示 round 计数 | P1 | 📋 待做 |
| MessagesPane disclosure：ToolCard 展开/收起 input/output 详情 | P1 | 📋 待做 |
| system.notice 事件渲染：上下文压缩、循环检测等系统事件在 UI 可见 | P1 | 📋 待做 |

### 10.5 真实环境验证

| 任务 | 优先级 | 状态 |
|------|--------|------|
| Ollama adapter 真实端到端测试（含 `agent` 模式工具循环） | P0 | 📋 待做 |
| MLX adapter 真实端到端测试（Apple Silicon 本地推理） | P1 | 📋 待做 |
| 多 runtime 同时配置的 fallback 路径实测 | P1 | 📋 待做 |

### 10.6 测试体系

| 任务 | 优先级 | 状态 |
|------|--------|------|
| `packages/query-engine` 核心 tool loop 单元测试 | P1 | 📋 待做 |
| `packages/permission-pipeline` 策略决策单元测试 | P1 | 📋 待做 |
| `packages/review-model` apply/revert 边界测试 | P1 | 📋 待做 |
| `apps/api` 端点集成测试（health/approve/cancel） | P2 | 📋 待做 |

### 10.7 Web 界面（后期）

| 任务 | 优先级 | 状态 |
|------|--------|------|
| Web surface skeleton — React SPA，消费 `apps/api` SSE 流 | P2 | 📋 待做 |
| Web 会话历史：列表 + 搜索 + 固定 | P2 | 📋 待做 |
| Web 审批 / review 界面，与扩展体验对齐 | P2 | 📋 待做 |

### 10.8 工作区安全与项目上下文

参考 Claude Code / Codex TUI 的设计，补全 Nexus 在工作区信任与项目上下文方面的缺口。

| 任务 | 优先级 | 状态 |
|------|--------|------|
| **Workspace 信任确认流程**：TUI 启动时检测当前目录是否受信任，展示确认界面（session 信任 / 永久信任 / 退出），信任列表持久化至 `~/.config/nexus-v1/trusted-dirs.json` | P0 | ✅ 已完成 |
| **nexus.md 项目记忆**：启动时读取 cwd 下的 `nexus.md`，内容注入系统 prompt 作为项目级上下文（类似 Claude Code 的 CLAUDE.md）；只读取，由用户手动创建维护 | P0 | ✅ 已完成 |

### 10.9 代码库上下文增强（RAG 三阶段路线）

> **战略定位**：V1 目标是**完全独立发行版**，不依赖 Python Nexus 后端。RAG 能力须在 V1 内原生实现。分三阶段渐进落地，每阶段独立可交付。

#### Phase A：Workspace Map 注入（当前实施中）

TUI 启动时递归扫描当前目录，生成结构化文件树（含大小），注入系统 prompt。模型拿到地图后可精准定位文件，无需盲目探索。

| 任务 | 优先级 | 状态 |
|------|--------|------|
| `buildWorkspaceMap(root)` — 递归扫描，跳过 `.git` / `node_modules` / `dist` 等噪音目录，输出缩进树 + 文件大小 | P0 | 🚧 实施中 |
| `QueryExecutionContext` 新增 `workspaceMap?: string`，`buildSystemPrompt` 注入为 `# Workspace File Map` 节 | P0 | 🚧 实施中 |
| 文件树上限：字符数 / 深度双重截断，防止超大 monorepo 撑爆 context | P0 | 🚧 实施中 |

**预期收益**：60% 的文件定位效率提升，零额外依赖，1-2 天交付。

#### Phase B：Python RAG API 桥接（过渡方案，可选）

> **注意**：因 V1 定位为独立发行版，Phase B 为**可选过渡方案**，不作为正式路线。仅在开发调试场景下启用，生产路线直接跳至 Phase C。

| 任务 | 优先级 | 状态 |
|------|--------|------|
| 检测 Python 后端可达性（`/api/health`），可达时启用 RAG 检索 | P3 | 📋 待定 |
| `onSubmit` 前调用 `/api/retrieve?q=...`，top-N 代码块追加至 system prompt | P3 | 📋 待定 |
| 不可达时静默降级到 Phase A（Workspace Map） | P3 | 📋 待定 |

#### Phase C：原生 TypeScript RAG（独立发行版正式路线）

> 完全脱离 Python 依赖，在 V1 内原生实现向量检索。这是独立发行版的核心竞争力。

| 任务 | 优先级 | 状态 |
|------|--------|------|
| **代码解析层**：集成 `tree-sitter`（Bun binding），提取函数/类/方法级别的代码块，附带文件路径 + 行号 | **P0** | 📋 规划中 |
| **Embedding 层**：调用本地模型 embedding API（Ollama `nomic-embed-text` 或 LM Studio embedding endpoint），生成向量 | **P0** | 📋 规划中 |
| **向量存储**：`sqlite-vec`（SQLite 扩展），零额外服务依赖，数据写入 `~/.local/share/nexus-v1/index/{project-hash}/` | **P0** | 📋 规划中 |
| **检索管道**：用户提问 → embed query → 余弦相似度检索 top-K → 注入 system prompt（按 context 剩余空间贪心填充） | **P0** | 📋 规划中 |
| **增量索引**：`FileWatcher`（`fs.watch`）监听变更，只重索引修改的文件 | P1 | 📋 规划中 |
| **`nexus index` CLI 命令**：手动触发全量索引，显示进度 | P1 | 📋 规划中 |
| **BM25 混合检索**：向量检索 + 关键词 BM25 双路结果 RRF 融合，提升精度 | P1 | 📋 规划中 |

**预期收益**：大型代码库（10k+ 行）精准定位相关代码块，context 利用率最大化。

### 10.10 Plugin SDK（长期）

| 任务 | 优先级 | 状态 |
|------|--------|------|
| 自定义工具注册接口：外部 JS 模块注入 ToolRegistry | P3 | 📋 待做 |
| 自定义 runtime adapter 接口：第三方模型服务接入 | P3 | 📋 待做 |
| 审计日志持久化：工具执行记录写入本地 SQLite | P3 | 📋 待做 |

---

## 11. 下一步优先级计划（Phase 6 进行中）

### 已完成（v1.6.0）

- ✅ **P0-C：TUI 会话持久化** — 自动保存至 `~/.local/share/nexus-v1/sessions/`，启动恢复上次会话，`/sessions` 列出历史
- ✅ **工具死循环防护** — 25 次总工具调用硬上限；工具结果注入上下文截断至 3000 chars，防止 context 爆炸
- ✅ **Review pane 全屏重构** — 完整 diff 显示、j/k 按行滚动、`[`/`]` 切换文件、终端行高自适应
- ✅ **Thinking stream 状态行** — 流式输出时显示 `THINKING — ~N tokens · X.Xs`
- ✅ **工具执行计时** — pending 时显示实时 elapsed，完成后显示总耗时
- ✅ **Prompt 简化** — 输入栏去掉模式徽章和边框，改为简洁 `❯ ask, plan, agent, or type /`
- ✅ **长消息折叠** — 非最近两条的完整消息超过 10 行时折叠，减少代码输出污染消息区
- ✅ **IdleScreen 命令更新** — 快速命令列表与实际可用 slash 命令同步

### 🚨 紧急修复（最高优先级，阻塞正常使用）

**P0-CRITICAL：多轮对话上下文缺失**

> **当前状态**：每次用户提交消息，`onSubmit` 都创建一个全新 `QueryEngine` 实例，conversation 仅包含 `[system prompt] + [当前消息]`，所有历史对话（包括上一轮模型生成的计划、读取的文件内容、中间分析）全部丢失。
>
> **影响**：Plan 模式下模型制定计划后用户说"执行"，模型完全不知道执行什么；多轮协作编辑无法正常工作；任何需要"记住上一步结果"的任务都会失败。这是产品可用性的根本缺陷。
>
> **对标**：Claude Code、Codex CLI 均维护贯穿整个会话的 `messages[]` 数组，每次提交时将完整历史随新消息一起发送给模型。这是所有 LLM 对话应用的标准做法。
>
> **修复方案**：
> 1. `QueryRunInput` 新增 `history?: Array<{role, content}>` 字段
> 2. `engine.run()` 内将 history 插入到 `[system prompt]` 和 `[当前用户消息]` 之间
> 3. `index.ts` 的 `onSubmit` 在每次提交前从 `store.getState().messages` 提取历史并传入
> 4. 会话历史上下文压缩逻辑（已有）仍然适用，控制总长度

### 🗺️ 当前冲刺（RAG Phase A）

**RAG-A：Workspace Map 注入** 🚧 实施中
> TUI 启动时扫描当前目录，生成结构化文件树注入 system prompt。模型拿到地图后可精准定位文件，不再盲目 grep。零依赖，1-2 天交付，60% 文件定位效率提升。

**战略方向确认：V1 独立发行版**
> V1 目标是完全脱离 Python Nexus 后端的独立二进制发行版。RAG Phase B（Python API 桥接）降级为可选过渡；RAG Phase C（原生 TS RAG）为正式长期路线。

---

### 第一批（当前最高优先级）

**P0-W1：Workspace 信任确认流程** ✅ 已完成
> 对标 Claude Code / Codex TUI 的安全启动流程。TUI 打开时检查当前目录是否在信任列表中，不信任则展示确认界面，用户选择 session 信任、永久信任或退出。信任决策持久化至 `~/.config/nexus-v1/trusted-dirs.json`。

**P0-W2：nexus.md 项目记忆注入** ✅ 已完成
> 启动时读取当前工作目录的 `nexus.md`，将内容作为项目级上下文注入系统 prompt。用户手动维护该文件记录项目规范、架构背景、特殊约定，无需每次重新说明。只读，不自动创建。

**P0-A：Shell 沙箱强化**
> 当前 `shell.run` 无命令分类，任意命令可执行。这是安全缺口，应先于功能扩展修复。

- 在 tool registry 中为 `shell.run` 增加命令预检 hook
- 高危命令（rm -rf / curl / sudo 等）走 permission 审批而非自动执行
- 只读命令（ls / cat / grep / git status）可自动通过

**P0-B：Ollama 真实端到端验证**
> Ollama adapter 代码完整，但未在真实 Ollama 实例上验证 agent 模式工具循环。需要实测并修复边界问题。

### 第二批（体验提升）

**P1-A：VS Code 扩展 V1 事件完整渲染**
> `handleV1QueryEvent` 已接入但 webview 的活动条、工具卡片、审批卡尚未完整适配 V1 事件结构。

**P1-B：Debug 模式（`--debug` 启动参数）**
> 展开所有工具事件详情，显示 round 计数、loop detection 触发信息。

**P1-C：MessagesPane ToolCard 展开/收起**
> 工具调用 input/output 改为可折叠 disclosure 组件，减少噪音。

### 第三批（测试与健壮性）

**P2-A：核心包单元测试**
> `query-engine` tool loop、`permission-pipeline` 策略决策、`review-model` apply/revert 基础覆盖。

**P2-B：API bridge 端点集成测试**
> `/v1/health` / `/v1/nexus/approve` / `/v1/nexus/cancel` 可重复执行的集成测试。

---

## 12. 实施红线

以下行为违反 V1 路线，发现即回滚：

- 把 QueryEngine 业务逻辑塞到 VS Code 扩展内部
- 把工具执行直接放进 React 组件或 webview
- 把 review 语义拆成多个并行入口（apply 必须通过 review-model）
- 把多模型协同退化成"只是一个模型下拉框"
- Shell 命令在无审批情况下直接执行高危操作
- 在未冻结协议的情况下大规模改动 event-protocol 类型

---

## 13. 版本快照（当前）

| 项目 | 状态 |
|------|------|
| 当前版本 | v1.7.4 |
| 当前 Phase | Phase 6（增强层）启动 |
| TUI 入口 | `bun run tui` |
| API Bridge | `bun run serve`（port 7860） |
| 运行时配置 | `~/.config/nexus-v1/runtime.json` |
| 默认模型 | `qwen/qwen3.6-35b-a3b`（LM Studio） |
| 支持 runtime | LM Studio / openai-compatible / Ollama / MLX |
| 内置工具 | workspace.describe/list · file.read/write/str_replace/grep · shell.run · agent.delegate |
| VS Code 扩展 | v0.5.1，支持 V1 QueryEvent + 旧 Python API 双格式 |
