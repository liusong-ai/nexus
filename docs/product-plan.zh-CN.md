# Nexus 产品化优化计划

本文档用于持续记录 Nexus 从“功能原型”走向“可用产品”的系统性优化路线，覆盖后端事实约束、项目与索引绑定、Web UI、VS Code 扩展、发布质量与验收机制。

这份文档应作为本地长期维护的正式项目计划表，后续所有产品化推进都建议以它为主进行更新。

## 北极星目标

Nexus 最终应成为一个值得信赖的本地代码代理产品，它应该做到：

- 总是绑定到正确的当前项目，不会静默回答错仓库的内容
- 只展示必要的过程透明度，让用户放心，而不是暴露过多内部实现细节
- 能以一致的方式完成读代码、规划、修改、审阅、应用补丁
- 在 CLI、Web UI、VS Code 扩展之间保持统一的产品心智
- 整体体验更像成熟产品，而不是实验面板

## 产品原则

1. 项目身份必须默认正确。
2. 已验证事实必须与模型推断分离。
3. UI 优先服务任务完成，而不是服务系统自检。
4. 改代码流程必须以 diff / review / 可回退 为中心。
5. 高级能力可以保留，但必须渐进式暴露。
6. CLI、Web UI、VS Code 扩展应共享同一套用户心智。

## 当前判断

### 已经具备的优势

- 本地化架构完整，已具备 RAG、MCP、REST API、Web UI、终端对话、VS Code 扩展
- `project + workspace_root` 的项目绑定链路已经成型
- VS Code 扩展已有 patch preview、diff 打开、写回编辑器等能力
- 已支持会话历史、活动编辑器上下文、诊断注入、工作区 Git 快照
- 思考态与任务队列已经开始向 Claude / Codex 的产品风格靠拢

### 仍然阻碍产品化的关键问题

- UI 仍暴露了过多系统内部概念
- 一些 grounding 仍主要依赖 prompt，而不是依赖强约束策略
- IDE 集成仍偏 Webview，而不是偏编辑器原生
- 视觉已经变好，但还没有形成统一、稳定的交互系统
- 错误恢复、接受修改、发布前验收还不够成熟

## 对照 Claude / Codex 的差异分析

### 功能差距

| 领域 | Nexus 当前状态 | Claude / Codex 目标状态 | 差距 |
|---|---|---|---|
| 项目 grounding | 已改善，但部分仍靠 prompt 约束 | 活跃工作区身份由系统强约束保证 | 需要更强的后端事实约束和结构化检查 |
| IDE 集成 | 侧栏能力强，编辑器原生能力中等 | 深度集成编辑器、diff、右键、quick fix | 需要更多原生入口 |
| 任务模型 | 以消息流为主 | 以任务生命周期为主 | 需要明确的 task 状态模型 |
| 权限模型 | 下拉式粗粒度控制 | 更符合用户直觉的上下文化审批 | 需要细粒度、可解释的授权体验 |
| 代码应用 | 回答后附带动作入口 | 以 diff 审阅与 accept/reject 为中心 | 需要更明确的 review-first 流程 |
| 失败恢复 | 主要靠报错信息 | 有引导性恢复建议和可执行下一步 | 需要更强的恢复路径设计 |

### 样式 / 交互差距

| 区域 | 当前 Nexus | 目标状态 |
|---|---|---|
| 顶部栏 | 仍偏调试信息栏 | 更轻、更像产品身份栏 |
| 思考态 | 已改善，但仍略带实现感 | 更像 Claude/Codex 的轻状态条 |
| Composer | 功能强，但信息密度偏高 | 更少控制项、更强主路径 |
| Settings | 兼具偏好和运维工具 | 偏好设置与项目工具解耦 |
| Code actions | 仍能看出自定义模块痕迹 | 更接近原生 diff/apply 工作流 |
| Plan 渲染 | 功能可用 | 还需要更细的层级、节奏和状态语言 |

## 工作流分组

## WS1. 后端事实约束与 Grounding

### 目标

让项目级回答“默认可信”，而不是“尽量不要出错”。

### 需要解决的问题

- 模型仍可能把真实文件结构与推断内容混写
- 仓库检查还不是一等能力
- 最终总结没有稳定地区分“观察到的事实”和“模型推断”

### 交付物

- 结构化的仓库检查结果 schema
- 面向项目结构 / 更新日志 / 架构问题的强制 preflight
- 仅基于已验证事实的目录树输出模式
- 明确区分：
  - 工作区已验证事实
  - README / CHANGELOG 的文档说法
  - 模型推断

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| BG-1 | 增加结构化 `inspect_repository` 结果，返回根目录、项目名、顶层树、关键文档、Git 信息 | P0 | 已完成 | Agent 使用结构化仓库快照，而不是自由拼目录结构 |
| BG-2 | 对项目级问题强制执行 preflight | P0 | 已完成 | “项目结构/最近更新/架构”类问题总会先检查仓库 |
| BG-3 | 在后端总结阶段加入“事实约束” | P0 | 进行中 | 目录树只来自已验证结果，不允许自由脑补 |
| BG-4 | 在回答中区分 verified / documented / inferred | P1 | 计划中 | 混合来源的内容变得显式可见 |
| BG-5 | 增加错误项目 / 伪造目录树的回归测试 | P0 | 进行中 | 当前这类问题被测试覆盖 |

## WS2. 项目与索引路由可靠性

### 目标

确保搜索、上下文、工具执行始终绑定当前项目，不再出现静默 fallback。

### 需要解决的问题

- 空索引 / 错误索引创建不应留下误导性的项目壳
- 路由不应回退到陈旧命名空间
- 扩展、Web UI、CLI、后端需要统一同一套项目解析规则

### 交付物

- 单一的项目解析策略
- 去掉隐式 `default` 命名空间逻辑
- 索引创建与索引状态的强校验
- 面向用户的索引健康状态提示

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| PI-1 | 将项目解析逻辑沉淀为共享 helper | P0 | 进行中 | CLI/Web/UI/扩展从同一规则推导项目身份 |
| PI-2 | 识别 stale / empty index，并给出明确 UI 状态 | P0 | 已完成 | 用户能看到“索引缺失/空/过期”的明确状态 |
| PI-3 | 增加 index health 接口，返回文件数、节点数、manifest 时间等 | P1 | 已完成 | 前端可以稳定展示项目索引健康度 |
| PI-4 | 在仓库发生变化时给出重建索引建议 | P1 | 计划中 | 索引失效时有明确恢复路径 |
| PI-5 | 增加多工作区、嵌套 git repo、非法 root 的测试 | P0 | 计划中 | 关键路由错误在发布前可被拦住 |

## WS3. Agent 产品体验模型

### 目标

把 Agent 模式从“工具调用 + 回答”提升为“可信任务流”。

### 需要解决的问题

- 工具事件仍带有较强实现感
- 思考态虽已改善，但还不够统一、产品化
- 任务生命周期不够明确

### 交付物

- 统一的 task 状态模型
- 更清晰的 thinking / working / planning / completed 状态
- 用活动摘要替代原始工具罗列
- 在 thinking、acting、editing、done 之间形成稳定的产品语言

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| AG-1 | 引入任务对象模型：pending / inspecting / planning / editing / completed / errored | P1 | 计划中 | 各端可共享统一任务状态 |
| AG-2 | 默认使用紧凑活动摘要替代原始工具卡片 | P0 | 进行中 | 用户看到的是过程摘要，而不是调试卡片 |
| AG-3 | 将详细 trace 收到 disclosure / debug 模式后 | P1 | 计划中 | 高级可观测性保留，但主体验不被污染 |
| AG-4 | 后端直接输出”当前在做什么”的结构化状态摘要 | P1 | 计划中 | 前端不必再从工具名反推语义状态 |
| AG-5 | 增加任务级 cancel / resume / retry 模型 | P1 | 计划中 | 长任务可管理、可恢复 |
| AG-6 | 并行工具调用：同轮多个 tool_call 并发执行（asyncio.gather） | P0 | 已完成 | 同轮多工具不再串行等待，延迟明显降低 |
| AG-7 | 上下文自动压缩（auto compaction）：超过 80k chars 时将中间工具消息归纳为系统摘要 | P0 | 已完成 | 长任务不再因 context 溢出而截断或报错 |
| AG-8 | Plan 模式步骤间传递完整 context（保留首步+近两步，字符上限 6000） | P1 | 已完成 | 计划步骤不再因截断丢失早期发现的关键事实 |
| AG-9 | reasoning_content 渲染为可折叠 Thought 区块（Web UI + VS Code 扩展） | P0 | 已完成 | 思维链内容折叠展示，不污染主回答流 |

## WS4. VS Code 扩展产品化

### 目标

把 VS Code 扩展从“强功能侧栏原型”推进为“可信 IDE 助手”。

### 需要解决的问题

- 目前仍然偏 Webview 驱动，而不是编辑器驱动
- 主界面暴露的控制项仍偏多
- VS Code 原生能力利用还不够深

### 交付物

- 更简洁的主 composer
- 编辑器原生入口
- 更成熟的 patch review / apply 流程
- 更稳的会话与项目管理

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| VS-1 | 将主 composer 控制项收敛为 mode / model / send / 轻量 context indicator | P0 | 进行中 | 主输入区更像产品而不是控制台 |
| VS-2 | 将 reasoning / permissions 等高级控制移入次级层 | P0 | 已完成 | 首屏复杂度明显降低 |
| VS-3 | 增加编辑器右键入口：Ask / Explain / Refactor / Fix with Nexus | P0 | 已完成 | 用户可直接从代码发起工作流 |
| VS-4 | 增加 diagnostics quick fix 集成 | P1 | 已完成 | 问题面板可直接触发修复 |
| VS-5 | 强化 diff-first apply 流程，弱化 snippet 级按钮 | P0 | 进行中 | 改代码更像 Claude/Codex 的审阅模式 |
| VS-6 | 顶部调试信息改为正式产品视图，可选 debug overlay | P1 | 计划中 | 顶部更轻，但排障能力仍保留 |
| VS-7 | 优化会话历史：分组、搜索、固定、工作区元数据 | P2 | 计划中 | 历史记录可扩展，不会越用越乱 |
| VS-8 | 为扩展补 smoke test 与回归验证 | P1 | 计划中 | 扩展可发布性增强 |

## WS5. Web UI 对齐

### 目标

让 Web UI 与 VS Code 扩展足够一致，避免用户感觉自己在学两套产品。

### 需要解决的问题

- 两端的状态语言仍有差异
- 思考态 / 任务态的视觉层级还未完全统一
- 聊天和管理面板仍有混合感

### 交付物

- 统一的交互语言
- 更一致的 thought process 呈现
- 更明确的“使用态”和“管理态”分层

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| WB-1 | Web UI 思考态和活动摘要与扩展对齐 | P0 | 进行中 | 两端的过程语言保持一致 |
| WB-2 | 将后台管理与日常对话进一步解耦 | P1 | 计划中 | 用户进入页面时优先看到可用对话产品 |
| WB-3 | 强化项目/索引健康状态展示 | P1 | 计划中 | 索引失败和项目状态一眼可见 |
| WB-4 | 补齐与扩展一致的 patch/apply/review 语义 | P2 | 计划中 | 跨端编辑体验不割裂 |

## WS7. 安全护栏与 Blackbox 控制

### 目标

让 Agent 的工具执行有可信边界，而不是完全依赖 prompt 约束或模型自制力。

### 需要解决的问题

- `_is_safe` 白名单包含 `python`/`node`/`curl` 等任意代码执行入口，白名单设计失效
- `read_file` 的 `resolve_path` 不防止路径穿越（`../../etc/passwd`）
- `fetch_url` 无内网地址过滤，存在 SSRF 风险
- `sql_query` 对 DDL/DML 无审批，可直接执行 `DROP TABLE`
- 工具执行结果直接注入上下文，存在 prompt injection 风险
- 长任务无取消入口，无审计日志

### 交付物

- 分层命令白名单（读取层 / 构建层 / 执行层）
- 路径沙箱：限制 read_file / list_directory 在 workspace_root 内
- 内网地址过滤（SSRF 防护）
- 写操作（write_file / run_command 写文件）前端审批机制

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| SEC-1 | 重新设计 `_is_safe` 白名单：读取层（ls/cat/grep/git）/ 构建层（python/npm）/ 执行层（需显式授权） | P0 | 计划中 | python/curl 不再默认安全，改代码执行需用户授权 |
| SEC-2 | `resolve_path` 加路径沙箱：workspace_root 之外的路径拒绝访问 | P0 | 计划中 | 路径穿越攻击被系统层拦截，不依赖模型自制 |
| SEC-3 | `fetch_url` 过滤内网地址（127.x / 192.168.x / 10.x / 169.254.x） | P0 | 计划中 | SSRF 向量被封堵 |
| SEC-4 | 引入 `write_file` / `apply_patch` 工具，替代 run_command 间接写文件 | P1 | 计划中 | 写操作有明确工具入口，可配合审批机制拦截 |
| SEC-5 | 前端工具审批 UI：run_command / write_file 触发 allow/deny 弹窗 | P1 | 计划中 | 危险操作在执行前可被用户拦截 |
| SEC-6 | tool result 来源标记：工具输出在注入上下文时做隔离，防止 prompt injection | P1 | 计划中 | fetch_url 等外部内容不能伪装成用户指令 |
| SEC-7 | 工具执行审计日志：记录每次工具调用的工具名、参数、结果摘要、时间 | P2 | 计划中 | 出问题时有可追溯的操作记录 |

## WS6. 发布质量与可观测性

### 目标

让产品“可发布、可维护、可回归验证”，而不仅是“演示可用”。

### 需要解决的问题

- 还没有系统性的产品验收清单
- 关键场景缺乏完整回归覆盖
- 调试可见性存在，但还没有成体系

### 交付物

- 产品验收清单
- 扩展与后端回归测试
- 清晰的问题分类体系
- 面向版本发布的检查表

### 任务表

| ID | 任务 | 优先级 | 状态 | 完成标准 |
|---|---|---|---|---|
| RL-1 | 制定 CLI / Web UI / 扩展 / MCP / API 验收矩阵 | P0 | 进行中 | 每次发布有统一验证标准 |
| RL-2 | 为路由、索引、diff apply、session restore 建回归测试 | P0 | 计划中 | 当前关键故障被稳定防回归 |
| RL-3 | 建立结构化 debug 模式，用于项目路由和工具执行排查 | P1 | 计划中 | 排障不再依赖临时 UI 文案 |
| RL-4 | 增加 VSIX 打包、安装、冒烟验证流程 | P1 | 计划中 | 扩展发布流程可重复执行 |
| RL-5 | 建 issue 标签体系：grounding / routing / UX / editor / release | P2 | 计划中 | 后续工作组织更清晰 |

## 里程碑

| 里程碑 | 范围 | 目标结果 |
|---|---|---|
| M1. Grounding 与路由可信化 | WS1 + WS2 的 P0 | 不再静默回退，不再伪造目录树，索引状态可见 |
| M2. Agent 体验产品化 | WS3 + WS4 的 P0 | 思考态更自然，composer 更简洁，diff-first 工作流成型 |
| M3. 跨端一致性 | WS5 的 P0/P1 | Web UI 与扩展共享相同的任务和项目语言 |
| M4. 发布就绪 | WS6 + 其余 P1 | 有稳定验收标准、冒烟流程和回归体系 |

## 当前 P0 进展快照

### 已完成

- 后端已切到结构化仓库检查，项目级问题会先执行 preflight。
- 扩展与后端已绑定 `project + workspace_root`，并去掉错误的 `default` 回退路径。
- 已补齐项目索引健康状态，包括 `未索引 / 空索引 / 需刷新 / 健康`。
- VS Code 扩展主 composer 已明显收敛，`reasoning / permissions` 已移入设置页。
- 扩展已支持编辑器右键入口与 diagnostics quick fix。

### 进行中

- 最终回答阶段的“已验证事实 / 文档事实 / 推断”分层还要继续加强。
- diff-first 编辑流已经成型，但 patch / snippet / worktree 仍需进一步统一成单一审阅模型。
- Web UI 已开始对齐扩展端状态语言与 `Review changes` 入口，但两端仍有细节差异。

### 下一步建议

1. 把 diff / patch / snippet 全部收敛到统一的 `Review changes` 审阅模型。
2. 补一轮端到端验收，覆盖项目绑定、索引健康、右键入口、quick fix、patch review。
3. 补更多回归测试，尤其是错误项目、空索引、诊断入口和编辑流。

## P0 实施级拆解

这一节把上面的 roadmap 继续细化成可以直接执行的实施项，重点补充：

- 需要改哪些文件
- 需要加哪些接口或状态字段
- 前后端如何对齐
- 每个 P0 项的验收标准与风险点

### P0-A. 后端事实约束与仓库检查

#### 目标

让“当前项目 / 项目结构 / 最近更新 / 架构”类问题不再依赖模型自由发挥，而是先基于结构化仓库检查结果，再进入回答。

#### 涉及文件

- [nexus/api/agent.py](/Users/aistation/AI/workspace/nexus/nexus/api/agent.py)
- [nexus/api/server.py](/Users/aistation/AI/workspace/nexus/nexus/api/server.py)
- [tests](/Users/aistation/AI/workspace/nexus/tests)

#### 需要补的能力

| 能力 | 作用 |
|---|---|
| `inspect_repository` | 结构化返回仓库事实，而不是自然语言总结 |
| `repo_question_detected` | 识别项目级问题并触发 preflight |
| `verified_tree` | 仅来自真实文件系统的限深目录树 |
| `doc_snapshot` | README / CHANGELOG 的结构化摘要 |
| `fact_guardrails` | 禁止最终回答输出未验证目录结构 |

#### 建议结果结构

```json
{
  "workspace_root": "/abs/path",
  "project_name": "localrag",
  "readme_exists": true,
  "changelog_exists": true,
  "top_level_entries": ["app", "config", "docs", "knowledge", "README.md"],
  "verified_tree": [
    {"path": "app", "type": "dir", "children": [...]},
    {"path": "README.md", "type": "file"}
  ],
  "git": {
    "is_repo": true,
    "branch": "main",
    "has_uncommitted_changes": false
  },
  "doc_summary": {
    "readme_title": "LocalRAG",
    "changelog_latest_version": "0.5.0"
  }
}
```

#### 实施步骤

1. 在 `agent.py` 里统一识别仓库级问题。
2. 对仓库级问题在工具循环前先执行 `inspect_repository`。
3. 将检查结果作为结构化对象注入，而不是长自然语言说明。
4. 最终回答若要输出目录树，只能使用 `verified_tree`。
5. 若工作区名与 README 产品名不同，必须同时报告，禁止互相覆盖。

#### 验收标准

- 同一个工作区连续提问 10 次，项目名不漂移。
- 输出目录树时，不再出现不存在的子目录或文件。
- 文档产品名与工作区目录名不一致时，回答会显式区分。

#### 风险点

- 结构化仓库结果过大，可能拉高 token 消耗。
- 限深目录树过浅，可能影响大仓库分析质量。
- preflight 过重会增加延迟，需要做问题分类。

### P0-B. 项目与索引健康模型

#### 目标

把“索引是否可用、是否为空、是否过期”变成系统内显式状态，而不是靠用户猜。

#### 涉及文件

- [nexus/api/server.py](/Users/aistation/AI/workspace/nexus/nexus/api/server.py)
- [nexus/ui/web.py](/Users/aistation/AI/workspace/nexus/nexus/ui/web.py)
- [nexus/cli.py](/Users/aistation/AI/workspace/nexus/nexus/cli.py)
- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)

#### 建议接口

`GET /v1/projects/health?project=<name>`

建议返回：

```json
{
  "project": "localrag",
  "indexed": true,
  "indexed_files": 41,
  "vector_nodes": 8802,
  "manifest_age_seconds": 320,
  "workspace_root": "/abs/path",
  "stale": false,
  "empty": false,
  "last_indexed_at": "2026-04-21T10:20:00Z"
}
```

#### 前端状态

| 状态 | 文案建议 | 主动作 |
|---|---|---|
| 未索引 | `当前工作区尚未建立索引` | `立即索引` |
| 空索引 | `索引存在，但没有可用文件` | `重建索引` |
| 过期 | `索引可能已过期，建议刷新` | `刷新索引` |
| 健康 | `已索引 · 41 文件 · 8802 节点` | 无阻塞动作 |

#### 验收标准

- Web UI 和扩展都能明确看到索引健康状态。
- 空索引不再被误认为可用项目。
- Agent / Plan 在索引缺失时给出正确恢复路径。

### P0-C. VS Code 主体验收敛

#### 目标

让扩展主界面更接近 Claude / Codex 的产品态，而不是控制台式 Webview。

#### 涉及文件

- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)
- [vscode-extension/media/styles.css](/Users/aistation/AI/workspace/nexus/vscode-extension/media/styles.css)
- [vscode-extension/package.json](/Users/aistation/AI/workspace/nexus/vscode-extension/package.json)

#### 首屏保留内容

- 工作区身份
- 消息流
- 输入框
- 模式
- 模型
- 发送/停止
- 轻量 context 指示

#### 首屏应移出的内容

- reasoning preset
- permissions
- refresh models
- index workspace
- refresh git
- RAG / Memory
- diagnostics / selection 开关

#### 结构目标

| 区域 | 目标状态 |
|---|---|
| Top bar | 标题 + 当前工作区 + 轻量图标 |
| Messages | 聊天优先，思考态轻量化 |
| Composer | 一体化输入区 + 低决策工具条 |
| Settings | 真正的次级设置页 |
| Debug | 默认隐藏，仅排障时出现 |

#### 具体任务

| ID | 动作 | 说明 |
|---|---|---|
| VS-P0-1 | 收紧 composer 工具条 | 首屏只保留高频决策项 |
| VS-P0-2 | 弱化/隐藏 debug root line | 产品视图优先，排障信息后置 |
| VS-P0-3 | 统一 pill/dropdown/button 的尺寸和风格 | 建立正式控件语言 |
| VS-P0-4 | 思考区只显示轻状态和活动摘要 | 不再回到实现级卡片 |
| VS-P0-5 | 继续弱化 code actions | 普通代码块不打断主阅读流 |

#### 验收标准

- 首次打开扩展时，不需要理解一堆控制项。
- Agent 运行时，主要看到“正在做什么”，而不是“调用了哪些工具”。
- 页面不再像多个模块拼装，而更像一个统一产品。

### P0-D. diff-first 编辑链路

#### 目标

把“改代码”从回答后的附属动作，升级成真正的产品主路径。

#### 当前问题

- 仍有 snippet-first 的痕迹
- 修改入口分散在消息后部
- “将要改什么 / 已经改了什么”的感知不够清晰

#### 目标链路

1. 用户提出修改需求
2. Agent 形成变更
3. 系统生成 patch / diff
4. 用户预览
5. 用户接受 / 拒绝
6. 系统应用并反馈结果

#### 涉及文件

- [vscode-extension/extension.js](/Users/aistation/AI/workspace/nexus/vscode-extension/extension.js)
- [vscode-extension/media/main.js](/Users/aistation/AI/workspace/nexus/vscode-extension/media/main.js)
- [vscode-extension/media/styles.css](/Users/aistation/AI/workspace/nexus/vscode-extension/media/styles.css)
- [nexus/api/agent.py](/Users/aistation/AI/workspace/nexus/nexus/api/agent.py)

#### 验收标准

- 修改类请求优先进入 patch / diff review，而不是 snippet 卡片。
- 说明型代码块不会默认变成编辑器动作。
- patch preview 覆盖主要修改路径，且可以安全取消。

### P0-E. 产品级验收矩阵

#### 目标

在 P0 阶段就建立统一验收矩阵，防止体验迭代快于稳定性。

#### 验收维度

| 维度 | 核心问题 |
|---|---|
| 项目绑定 | 是否总是使用当前工作区 |
| 索引状态 | 未索引/空索引/过期索引是否提示正确 |
| Chat | 是否稳定返回且上下文绑定正确 |
| Agent | 是否正确读代码、规划、执行，不串项目 |
| Plan | 是否有稳定步骤流与完成态 |
| 修改链路 | patch preview / apply / open diff 是否正常 |
| 会话 | 新会话、切模型、恢复历史是否稳定 |
| Web UI | 是否与扩展使用一致的项目语义 |

#### 建议的最小验收清单

1. 打开一个新工作区，确认项目身份正确。
2. 在未索引状态下提问，确认系统给出正确提示。
3. 建立索引后再次提问，确认答案来自当前项目。
4. 切模型并新开 session，确认项目身份不漂移。
5. 发起修改请求，确认先进入 patch preview。
6. 在 Web UI 复测同类问题，确认与扩展结果一致。

## 文件级实施映射

| 范围 | 主要文件 |
|---|---|
| 后端 Agent / Plan / grounding | `nexus/api/agent.py`, `nexus/api/server.py` |
| 索引与项目状态 | `nexus/api/server.py`, `nexus/cli.py`, `nexus/ui/web.py` |
| VS Code 扩展宿主 | `vscode-extension/extension.js` |
| VS Code 扩展前端 | `vscode-extension/media/main.js`, `vscode-extension/media/styles.css` |
| 文档与发布 | `README.md`, `README.zh-CN.md`, `CHANGELOG.md`, `vscode-extension/README*.md` |

## 建议追加的任务字段

后续若把这份计划进一步工程化，建议为每项任务统一补这些字段：

| 字段 | 用途 |
|---|---|
| `owner` | 负责人 |
| `status` | planned / in_progress / blocked / done |
| `surface` | backend / web / vscode / cli / docs |
| `risk` | low / medium / high |
| `target_version` | 计划版本 |
| `acceptance` | 验收说明 |

## 推荐执行顺序

1. 先完成 grounding 与项目/索引路由硬化。
2. 再收敛扩展主 composer，把高级控制挪出首屏。
3. 再强化编辑器原生入口和 diff-first 编辑链路。
4. 再统一 Web UI 的过程语言和项目健康展示。
5. 最后锁定发布验收和自动化。

## 建议的近期动作

| 顺序 | 动作 | 价值 |
|---|---|---|
| 1 | 完成后端结构化仓库检查与已验证事实总结 | 彻底解决错项目 / 伪造结构问题 |
| 2 | 建立 index health 模型和前端警示状态 | 让空索引 / 过期索引显式可见 |
| 3 | 继续收敛 VS Code 主 composer 的控制项 | 立刻降低产品复杂度 |
| 4 | 以 diff-first 模式替代 snippet-first 的改代码入口 | 更接近 Claude/Codex 的产品感 |
| 5 | 增加编辑器原生入口 | 让 Nexus 更像 IDE 助手，而不是聊天侧栏 |
| 6 | 制定并执行产品验收清单 | 防止体验越来越多但稳定性跟不上 |

## 文档维护说明

- 每次关键任务落地后，更新本文档中的状态字段。
- 重大阶段变化应同步写入 `CHANGELOG.md`。
- 如果后续方向有明显调整，先更新计划，再继续开发。
- 后端、Web UI、VS Code 扩展相关的产品讨论，建议统一以本文档为主。 
