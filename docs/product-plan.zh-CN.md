# Nexus 产品化优化计划

本文档是 Nexus 从"功能原型"走向"可用产品"的正式计划表，覆盖后端事实约束、安全护栏、编辑链路、ReAct 体验、项目路由、Web UI、VS Code 扩展、发布质量。

所有产品化推进以本文档为主，每次关键任务落地后更新状态字段。

---

## 北极星目标

Nexus 最终应成为一个值得信赖的本地代码代理产品，它应该做到：

- 总是绑定到正确的当前项目，不会静默回答错仓库的内容
- 只展示必要的过程透明度，让用户放心，而不是暴露过多内部实现细节
- 能以一致的方式完成读代码、规划、修改、审阅、应用补丁
- 在 CLI、Web UI、VS Code 扩展之间保持统一的产品心智
- 整体体验更像成熟产品，而不是实验面板

---

## 产品原则

1. 项目身份必须默认正确。
2. 已验证事实必须与模型推断分离。
3. UI 优先服务任务完成，而不是服务系统自检。
4. 改代码流程必须以 diff / review / 可回退 为中心。
5. 高级能力可以保留，但必须渐进式暴露。
6. CLI、Web UI、VS Code 扩展应共享同一套用户心智。
7. 安全边界由系统层保证，不依赖模型自制力或 prompt 约束。

---

## 与 Claude / Codex 的差距总表（更新至 v0.5.2）

| 维度 | Nexus 当前状态 | Claude / Codex 目标状态 | 优先级 |
|---|---|---|---|
| 流式体验 | agent loop 里 `stream:False`，LLM 思考期间界面静止 | token 实时流出，thinking 和 text 并行渲染 | P0 |
| 编辑原语 | 无结构化写文件工具，靠 run_command 间接写 | `write_file` / `str_replace` 是核心工具 | P0 |
| 安全白名单 | `python`/`curl`/`node` 在安全白名单里 | 分层权限模型，写操作需审批 | P0（安全缺陷）|
| 路径沙箱 | `resolve_path` 不防路径穿越 | workspace_root 之外的路径系统层拒绝 | P0（安全缺陷）|
| 变更集审阅 | 每文件独立，无整体变更视图 | 统一 Changes 面板，整体 accept/reject | P1 |
| 任务生命周期 | 无 task_id，取消仅停客户端流 | task_id 管理，可取消/恢复/重试 | P1 |
| 失败恢复 | 报错结束，用户需重新开始 | 结构化恢复路径，可继续任务 | P1 |
| 模型降级 | 始终发 tools 字段，不兼容旧模型 | 检测 function calling 支持，自动降级 | P1 |
| 语言一致性 | 系统提示英文，用户中文 | 系统提示与用户语言匹配 | P1 |
| 提示词缓存 | 无缓存策略，每轮全量发送 | system prompt cache_control | P2 |
| SSRF 防护 | fetch_url 无内网地址过滤 | 内网地址过滤 | P0（安全缺陷）|
| SQL 写操作 | DDL/DML 无审批 | 写操作前端审批 | P1 |
| 审计日志 | 无工具执行记录 | 每次工具调用可追溯 | P2 |

---

## 里程碑

| 里程碑 | 范围 | 目标结果 | 状态 |
|---|---|---|---|
| M1. Grounding 与路由可信化 | WS1 + WS2 的 P0 | 不再静默回退，不再伪造目录树，索引状态可见 | ✅ 基本完成 |
| M2. 安全护栏硬化 | WS7 的 P0 | 路径沙箱、命令白名单重设计、SSRF 防护上线 | 🔄 进行中 |
| M3. Agent 体验产品化 | WS3 + WS4 的 P0 | 流式 LLM、write_file、diff-first 工作流、composer 收敛 | 🔄 进行中 |
| M4. 跨端一致性 | WS5 的 P0/P1 | Web UI 与扩展共享相同的任务和项目语言 | 📋 计划中 |
| M5. 发布就绪 | WS6 + 其余 P1 | 有稳定验收标准、冒烟流程和回归体系 | 📋 计划中 |

---

## WS1. 后端事实约束与 Grounding

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| BG-1 | 结构化 `inspect_repository`：根目录、项目名、顶层树、关键文档、Git 信息 | P0 | ✅ 已完成 | Agent 使用结构化仓库快照，而不是自由拼目录结构 |
| BG-2 | 对项目级问题强制执行 preflight | P0 | ✅ 已完成 | 项目结构/最近更新/架构类问题总会先检查仓库 |
| BG-3 | 后端总结阶段注入 `_repository_guardrails` 事实约束 | P0 | ✅ 已完成 | 目录树只来自已验证结果，规则以 system message 注入 |
| BG-4 | 在回答中区分 verified / documented / inferred | P1 | 📋 计划中 | 混合来源的内容变得显式可见 |
| BG-5 | 增加错误项目 / 伪造目录树的回归测试 | P0 | 🔄 进行中 | 当前这类问题被测试覆盖 |

---

## WS2. 项目与索引路由可靠性

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| PI-1 | 将项目解析逻辑沉淀为共享 helper | P0 | ✅ 已完成 | `nexus/core/project.py` — CLI/server 统一调用，server 兼容从 project.json meta 回填 workspace_root |
| PI-2 | 识别 stale / empty index，给出明确 UI 状态 | P0 | ✅ 已完成 | 用户能看到"索引缺失/空/过期"的明确状态 |
| PI-3 | index health 接口：文件数、节点数、manifest 时间 | P1 | ✅ 已完成 | 前端可以稳定展示项目索引健康度 |
| PI-4 | 仓库发生变化时给出重建索引建议 | P1 | 📋 计划中 | 索引失效时有明确恢复路径 |
| PI-5 | 多工作区、嵌套 git repo、非法 root 测试 | P0 | 🔄 进行中 | 关键路由错误在发布前可被拦住 |
| PI-6 | Web UI 从服务端 project meta 同步 workspace_root，不再依赖 localStorage | P0 | ✅ 已完成 | Web UI 选 CLI 索引的项目时 workspace_root 始终正确 |

---

## WS3. Agent / ReAct 体验

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| AG-1 | 引入任务对象模型：pending / inspecting / planning / editing / completed / errored | P1 | ✅ 已完成 | 各端可共享统一任务状态 |
| AG-2 | 默认使用紧凑活动摘要替代原始工具卡片 | P0 | ✅ 已完成 | 底部 activity strip 实时显示 Thinking/Working 状态，完成后折叠为 disclosure |
| AG-3 | 详细 trace 收到 disclosure / debug 模式后 | P1 | 📋 计划中 | 高级可观测性保留，但主体验不被污染 |
| AG-4 | 后端直接输出"当前在做什么"的结构化状态摘要 | P1 | ✅ 已完成 | 前端不必再从工具名反推语义状态 |
| AG-5 | 任务级 cancel / resume / retry（含服务端取消信号） | P1 | 🔄 进行中 | 长任务可管理、可恢复，停止按钮真正终止工具执行 |
| AG-6 | 并行工具调用（asyncio.gather） | P0 | ✅ 已完成 | 同轮多工具并发，延迟明显降低 |
| AG-7 | 上下文自动压缩（80k chars 阈值） | P0 | ✅ 已完成 | 长任务不因 context 溢出截断 |
| AG-8 | Plan 步骤间传递完整 context（首步+近两步，6k 上限） | P1 | ✅ 已完成 | 计划步骤不因截断丢失早期关键事实 |
| AG-9 | reasoning_content 渲染为可折叠 Thought 区块 | P0 | ✅ 已完成 | 思维链内容折叠展示，不污染主回答流 |
| AG-10 | **agent loop 改流式 LLM 调用（stream: True）** | P0 | ✅ 已完成 | LLM 思考期间 token 实时流出，消除静止感 |
| AG-11 | **系统提示语言与用户语言一致（中文用户发中文系统提示）** | P1 | ✅ 已完成 | 中文模型（Qwen 系列）指令遵从质量提升 |
| AG-12 | 模型能力检测：无 function calling 时降级到纯文本模式 | P1 | ✅ 已完成 | `_probe_tool_support()` 探测缓存，文本模式 ReAct 用 `<tool_call>` XML 格式 |

---

## WS4. VS Code 扩展产品化

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| VS-1 | Composer 控制项收敛：首屏只保留 mode/model/send/context indicator | P0 | 🔄 进行中（本轮） | 主输入区更像产品，RAG/Memory/diagnostics 移出首屏 |
| VS-2 | reasoning / permissions 移入次级设置 | P0 | ✅ 已完成 | 首屏复杂度明显降低 |
| VS-3 | 编辑器右键入口：Ask / Explain / Refactor / Fix with Nexus | P0 | ✅ 已完成 | 用户可直接从代码发起工作流 |
| VS-4 | diagnostics quick fix 集成 | P1 | ✅ 已完成 | 问题面板可直接触发修复 |
| VS-5 | **diff-first apply 流程**（依赖 write_file 工具） | P0 | ✅ 已完成 | file_change 事件 + diff review 卡片，扩展内 side-by-side diff 查看 |
| VS-6 | 顶部调试信息改为正式产品视图，可选 debug overlay | P1 | ✅ 已完成 | 顶部更轻，但排障能力仍保留 |
| VS-7 | 会话历史：分组、搜索、固定、工作区元数据 | P2 | 📋 计划中 | 历史记录可扩展，不会越用越乱 |
| VS-8 | 扩展 smoke test 与回归验证 | P1 | ✅ 已完成 | smoke-test checklist 内置于 package-extension.sh |
| VS-9 | **多文件变更集视图**：统一展示本次任务的所有文件改动 | P1 | 🔄 进行中（本轮） | 用户可整体 accept/reject，不再逐文件手动确认 |

---

## WS5. Web UI 对齐

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| WB-1 | Web UI 思考态和活动摘要与扩展对齐 | P0 | ✅ 已完成 | 底部 activity strip 两端一致，thinking block 折叠展示 |
| WB-2 | 将后台管理与日常对话进一步解耦 | P1 | ✅ 已完成 | Chat 设为默认落地页，nav 重排（对话/Skills/记忆在前，管理项后移） |
| WB-3 | 强化项目/索引健康状态展示 | P1 | 📋 计划中 | 索引失败和项目状态一眼可见 |
| WB-4 | 补齐与扩展一致的 patch/apply/review 语义 | P2 | 🔄 进行中 | 跨端编辑体验不割裂 |
| WB-5 | **Web UI Composer 控制项收敛**，与扩展首屏保持一致 | P1 | ✅ 已完成 | RAG/记忆/Skill/目录 移入 ⚙ 次级面板，主 toolbar 只保留 mode/model/send |

---

## WS6. 发布质量与可观测性

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| RL-1 | 制定 CLI / Web UI / 扩展 / MCP / API 验收矩阵 | P0 | ✅ 已完成 | 每次发布有统一验证标准 |
| RL-2 | 路由、索引、diff apply、session restore 回归测试 | P0 | 🔄 进行中 | 当前关键故障被稳定防回归 |
| RL-3 | 结构化 debug 模式，用于项目路由和工具执行排查 | P1 | 🔄 进行中 | 排障不再依赖临时 UI 文案 |
| RL-4 | VSIX 打包、安装、冒烟验证流程 | P1 | ✅ 已完成 | `scripts/package-extension.sh [--install]` 可重复执行，内置 smoke checklist |
| RL-5 | issue 标签体系：grounding / routing / UX / editor / release | P2 | 📋 计划中 | 后续工作组织更清晰 |

---

## WS7. 安全护栏与 Blackbox 控制

### 当前已确认的安全缺陷（必须修）

| 缺陷 | 具体问题 | 风险等级 |
|---|---|---|
| 命令白名单失效 | `python`/`node`/`curl`/`npm` 在 `_SAFE_PREFIXES` 里，可任意执行代码 | 🔴 高 |
| 路径穿越未防护 | `resolve_path` 会老实 resolve `../../etc/passwd` | 🔴 高 |
| SSRF 风险 | `fetch_url` 可访问内网地址（127.x / 192.168.x） | 🔴 高 |
| SQL 写操作无审批 | `sql_query` 可直接执行 `DROP TABLE` / `DELETE FROM` | 🟡 中 |
| Prompt injection | tool result 直接注入上下文，外部内容可伪装指令 | 🟡 中 |

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| SEC-1 | 重设计 `_is_safe` 白名单：读取层（ls/cat/grep/git/stat/find）/ 构建层（python/npm，需用户授权）/ 执行层（明确拒绝） | P0 | ✅ 已完成 | python/curl 移出安全层，三层分类体系上线 |
| SEC-2 | `resolve_path` 加路径沙箱：workspace_root 外路径拒绝访问 | P0 | ✅ 已完成 | 路径穿越被系统层拦截 |
| SEC-3 | `fetch_url` 过滤内网地址（127.x / 192.168.x / 10.x / 169.254.x / ::1） | P0 | ✅ 已完成 | SSRF 向量封堵 |
| SEC-4 | 引入结构化 `write_file(path, content)` 和 `str_replace(path, old, new)` 工具 | P0 | ✅ 已完成 | write_file + str_replace 均已实现，生成 unified diff |
| SEC-5 | 前端工具审批 UI：run_command / write_file 触发 allow/deny 确认 | P1 | 🔄 进行中 | 危险操作执行前可被用户拦截 |
| SEC-6 | tool result 来源标记，防止 prompt injection | P1 | ✅ 已完成 | 外部内容不能伪装成用户指令 |
| SEC-7 | 工具执行审计日志：工具名、参数摘要、时间、结果摘要 | P2 | 🔄 进行中 | 出问题时有可追溯记录 |

---

## WS8. 编辑链路（diff-first）

### 目标链路（对标 Claude Code）

```
用户提出修改需求
  → Agent 调用 str_replace / write_file 工具
  → 后端生成 unified diff
  → SSE 发送 file_change 事件 {path, diff, before, after}
  → 前端展示 review 界面（高亮 diff，accept / reject 按钮）
  → 用户 accept → 写入文件 / reject → 丢弃
  → 多文件变更集可整体审阅
```

### 涉及文件

| 文件 | 改动 |
|---|---|
| `nexus/api/agent.py` | 新增 `write_file` / `str_replace` 工具定义和执行逻辑 |
| `nexus/api/server.py` | 新增 `file_change` SSE 事件结构 |
| `vscode-extension/extension.js` | 接收 file_change 事件，写入编辑器或暂存区 |
| `vscode-extension/media/main.js` | 渲染 diff review 卡片，accept/reject 按钮 |
| `vscode-extension/media/styles.css` | diff review 卡片样式 |
| `nexus/ui/web.py` | Web UI 同步支持 file_change 渲染 |

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| ED-1 | 后端 `write_file` 工具（完整写入）+ `str_replace` 工具（精确替换）| P0 | ✅ 已完成 | Agent 可通过工具调用结构化写文件，返回 unified diff |
| ED-2 | `file_change` SSE 事件：携带 path / before / after / unified_diff | P0 | ✅ 已完成 | 前端有稳定事件消费写操作 |
| ED-3 | VS Code 扩展 diff review 卡片：高亮 diff + accept/reject | P0 | ✅ 已完成 | file_change 事件渲染为卡片，支持 side-by-side diff 查看 |
| ED-4 | 多文件变更集 panel：本次任务所有改动文件的统一视图 | P1 | 🔄 进行中（本轮） | 用户可整体 accept/reject |
| ED-5 | 变更集回滚：reject all → git checkout 恢复到任务开始时状态 | P1 | 🔄 进行中 | 任何修改操作都可安全撤销 |
| ED-6 | Web UI 补齐 file_change 渲染（与扩展对齐） | P2 | ✅ 已完成 | 跨端编辑体验不割裂 |

---

## 当前 P0 执行快照

### 已完成（截至 v0.5.3）

- 结构化仓库检查（BG-1/2/3）：preflight + verified tree + fact guardrails
- 项目路由绑定（PI-2/3/6）：workspace_root 从服务端 meta 回填，Web UI 不再依赖 localStorage
- VS Code 编辑器右键入口（VS-3）+ diagnostics quick fix（VS-4）
- ReAct 增强（AG-6/7/8/9/10/11）：并行工具、auto compaction、完整 plan context、thinking block、streaming LLM、语言自适应
- 安全护栏（SEC-1/2/3/4）：命令三层分类、路径沙箱、SSRF 防护、write_file/str_replace 工具
- 编辑链路（ED-1/2/3）：write_file + str_replace + file_change SSE + VS Code diff review 卡片
- 底部 activity strip（AG-2 / WB-1）：两端 Claude-style Noodling 栏，streaming 期间实时显示

### 已完成（本轮）

- **VS-1**：Composer 控制项首屏收敛（RAG/Memory/diagnostics 移出主界面）
- **VS-9 / ED-4**：多文件变更集 panel，统一 accept/reject
- **SEC-5 / AG-5 / ED-5**：审批 UI、服务端取消信号、基于任务起点的变更回滚
- **WB-2**：Web UI 对话优先落地页，nav 重排
- **WB-5**：Web UI Composer 次级控制收敛，与 VS Code 首屏一致
- **RL-4 / VS-8**：`scripts/package-extension.sh` 可重复 VSIX 打包 + smoke checklist

### 下一轮

- WB-3：加强 Web UI 中项目/索引健康度展示
- AG-3：详细 trace 移入 debug/disclosure 模式
- RL-2：路由、索引、diff apply、session restore 回归测试

---

## 文件级实施映射

| 范围 | 主要文件 |
|---|---|
| 安全护栏 | `nexus/mcp/tools/terminal.py`, `nexus/api/agent.py` |
| 后端 Agent / Plan / grounding | `nexus/api/agent.py`, `nexus/api/server.py` |
| 编辑工具 | `nexus/api/agent.py` |
| 索引与项目状态 | `nexus/api/server.py`, `nexus/cli.py`, `nexus/ui/web.py` |
| VS Code 扩展宿主 | `vscode-extension/extension.js` |
| VS Code 扩展前端 | `vscode-extension/media/main.js`, `vscode-extension/media/styles.css` |
| 文档与发布 | `README.md`, `README.zh-CN.md`, `CHANGELOG.md` |

---

## 文档维护说明

- 每次关键任务落地后，更新本文档中的状态字段（📋 → 🔄 → ✅）。
- 重大阶段变化同步写入 `CHANGELOG.md`。
- 后端、Web UI、VS Code 扩展相关的产品讨论，统一以本文档为主。
- 英文版计划（`docs/product-plan.md`）在重大结构变化后同步更新。
