# V1 Changelog

All notable changes to the Nexus V1 project are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [1.9.8] - 2026-04-27

### Added

#### 并行 Sub-Agent（agent.delegate）

- 模型现在可以在一次回复中发出多个 `/tool agent.delegate` 块，Nexus 会用 `Promise.all` 并发启动所有子引擎，充分利用 LM Studio 的并发推理能力
- 新增 `extractAllDelegates(text)` 函数：从模型回复中提取所有 `agent.delegate` 调用及其完整 JSON 参数
- 并发执行路径：为每个 delegate 预分配请求 ID（避免计数器竞态），独立走权限评估，并发调用 `executeTool`
- 结果合并：多个子 agent 的输出按 `[sub-agent N: task]` 格式拼接，作为单条 `[tool-result: agent.delegate (N parallel)]` 注入对话
- 系统提示规则 #4 更新：明确允许在一次回复中发出多个 `agent.delegate` 块，其余工具仍串行
- 单个 `agent.delegate` 调用仍走原有 `runToolInvocation` 路径，行为不变

---

## [1.9.7] - 2026-04-27

### Fixed

#### Agent 模式权限与 review 自动化

**权限提示（Agent 模式）**
- Agent 模式下，工作区范围内的文件操作（`file.write`、`file.str_replace`、`file.read` 等）自动批准，不再弹出权限确认框
- 仅保留对高风险操作的人工确认：`shell.run`（`processAccess: true`）、网络访问（`networkAccess: true`）、`critical` 级别操作

**Review 弹窗（Agent 模式）**
- Agent 模式下不再触发 `review.changes` 事件，不显示 diff 确认界面，文件直接写入
- Chat / Plan 模式行为不变，仍会弹出 diff review

**项目创建轮次限制修复**
- Agent 模式最大轮次：12 → 40，工具调用上限：25 → 80
- 轮次警告仅在剩余 ≤ 3 轮时才出现（原来每轮都显示），避免模型过早放弃
- 系统提示规则 #3：新建文件跳过 `file.read` 步骤，每文件节省一轮

---

## [1.9.6] - 2026-04-26

### Fixed

#### 流式状态标签上下文化

- `AssistantTurn` 新增 `lifecycle` prop，接收当前 `TaskLifecycleState`
- 新增 `streamingLabel()` 函数，根据 lifecycle 返回语义准确的状态标签：`classifying` → ANALYZING、`planning` → PLANNING、`editing` → EDITING、`acting` → RUNNING、其他 → THINKING
- 状态标签仅在尚无输出文本时显示（`!hasText`）；文本已开始流出时光标本身即为指示，不再叠加标签
- `MessagesPane` 渲染中，仅对最后一条正在流式传输的消息传入 `lifecycle`，历史消息不受影响

---

## [1.9.5] - 2026-04-26

### Fixed

#### 文件操作可靠性全面修复

**重复读取文件（Issue 1）**
- loop-detected 消息针对 `file.read` 特化：明确告知模型"该文件内容已在对话历史中，搜索 [tool-result: file.read] 即可找到，不要再次读取"
- 系统提示新增 `file.write` 字段说明，减少模型猜测字段名

**file.write 无法写入内容（Issue 2）**
- 新增字段别名：除 `text` 外，同时接受 `content`、`body` 字段（模型常用 `content`）
- 当 `text`/`content`/`body` 均为空时返回明确错误，提示使用 heredoc 格式

**多文件创建只成功第一个（Issue 3）**
- 新增 `extraToolNames()` 函数检测模型在单次 response 中发出多个 `/tool` 调用
- 执行第一个工具后，将剩余工具名注入对话：`[multi-tool] Only the first was executed. Call the remaining tools ONE AT A TIME: file.write, file.write, ...`
- 系统提示规则 4 明确：多文件创建必须每轮一个

**str_replace 频繁失败（Issue 4）**
- 新增行级空白归一化 fuzzy fallback：精确匹配失败时，逐行比对（忽略行首空白差异），成功则使用原文件真实行替换，避免缩进不一致导致的误判
- 错误信息引导模型重新读取文件再尝试

**Sub-agent 调用异常（Issue 5）**
- child engine 补充 `resolvePermission` 回调：workspace 内的文件读写操作自动 allow（scope: task），无需用户交互；workspace 外的操作 deny
- child engine 继承父任务的 `projectContext` 和 `workspaceMap`，子 agent 拥有完整项目上下文

---

## [1.9.4] - 2026-04-26

### Fixed

#### 分隔线溢出 & TopBar 重复渲染

**根因**：`height={stdout.rows}` 令 yoga 在计算 column flex 子元素宽度时出错，导致 root Box 被赋予异常宽度（数百列），进而引发：
- `justifyContent="space-between"` 把右侧内容推到终端可见区外，换行后出现
- `"─".repeat(stdout.columns)` 拿到错误列数后生成超长字符串，绕行多次

**修复**：
- 移除 App.tsx root Box 的 `height={stdout.rows}` 和内容列的 `overflow="hidden"`；alternateScreen 提供干净画布，不需要额外高度约束
- TopBar / BottomBar / HRule 分隔线全部改为 `wrap="truncate"` + 超长重复字符串（500/200个）；Ink 的 yoga 引擎按容器实际宽度截断，不再依赖手动计算 `stdout.columns`
- 移除 TopBar、BottomBar、primitives.tsx 中已不需要的 `useStdout` 调用

---

## [1.9.3] - 2026-04-26

### Fixed

#### 全屏 TUI 模式（Alternate Screen）

- `render()` 启用 `alternateScreen: true`：进入独立屏幕缓冲区（与 vim / htop / less 相同机制），退出时自动恢复原始终端内容，不再污染 scrollback history
- Ink 内置光标隐藏/恢复，无需手动写 `\x1b[?25l` / `\x1b[?25h`
- 移除手动 `process.stdout.on("resize", ...)` handler：Ink interactive 模式已内置 resize 监听，不再双重触发重渲染
- 移除 TrustGate 结束后手动写 `\x1b[3J\x1b[2J\x1b[H` 清屏序列：进入 alternate screen 自然获得干净画布
- `patchConsole: true` 显式声明（原为默认值），确保 TUI 运行期间任何 `console.log` 都通过 Ink 路由，不会破坏渲染

#### 全屏布局自适应

- App 根 `<Box>` 加 `height={stdout.rows}`：布局精确占满终端行数，resize 时 Ink 触发重渲染，`stdout.rows` 即为当前值，自动适应
- 内容区（TopBar 与底栏之间）设 `flexGrow={1}`，确保中间消息区填满剩余高度
- 内容列加 `overflow="hidden"`，防止超长内容撑破 yoga 布局高度约束

#### 杂项

- TUI 启动前的配置缺失警告改为写 `stderr`，不在进入 alternate screen 前向 stdout 打印残留文字

---

## [1.9.2] - 2026-04-26

### Fixed

#### `file.str_replace` 工具健壮性修复

- **字段名兼容**：除 `find`/`replace` 外，额外接受模型常用别名 `old`、`old_string`、`old_text`、`search`（查找）和 `new`、`new_string`、`new_text`、`replacement`（替换），减少因字段名猜测错误导致的 "non-empty" 失败
- **`$` 注入修复**：将 `String.prototype.replace(find, replace)` 改为 slice 拼接，消除替换内容含 `$&`、`$1` 等特殊字符时静默错误替换的 bug
- **多处匹配保护**：`find` 字符串在文件中出现多次时，返回明确错误（"匹配多处，请添加更多上下文"），不再静默替换第一处
- **错误信息优化**：`find` 为空或文本未找到时，错误提示包含 heredoc 用法引导，降低重试成本

#### 系统提示词强化

- `file.str_replace` heredoc 示例（`<<<FIND … FIND>>> <<<REPLACE … REPLACE>>>`）写入系统提示的工具调用格式说明，模型默认使用 heredoc 避免 JSON 多行转义失败
- 规则 3 明确列出 `find`/`replace` 字段名，并说明必须精确匹配（含空白缩进）
- 工具列表去除无意义的 `{...}` 占位，保持说明简洁

#### 移除 TaskPanel 右侧面板

- `TaskPanel` 内容暂未完善，移除以避免布局干扰
- `MessagesPane` 消息区现在占满全宽，不再预留右侧空间

---

## [1.9.1] - 2026-04-26

### Fixed

#### TaskPanel 固定右侧面板（不再被左侧内容高度影响）

- `App.tsx` 主内容区从纯垂直布局改为 `flexDirection="row"` 双栏：
  - 左列 `flexGrow=1`：消息区 + ActivityStrip
  - 右列固定 28 字符：`TaskPanel`（任务 lifecycle、子 Agent 状态）
- 无论左侧消息多长，右侧 Task 面板始终可见，不再被推出屏幕
- 移除独立的 `SubtaskStrip`（功能已由 TaskPanel 承载）
- `MessagesPane` 新增 `reservedRight` prop，有 TaskPanel 时文字截断宽度同步缩减，防止文本溢出右侧面板

#### `/skill` 子菜单名称列宽自适应

- `Prompt.tsx` 命令列宽从固定 `width={18}` 改为动态计算：`max(所有候选命令长度) + 1`
- 修复 `/skill security-review`（22 字符）、`/skill design-review`（20 字符）等长命令在补全列表中换行的问题

#### Skill 二进制安装路径修复

- `install-local` 脚本将 skills 目录从 repo 根（`.`）改为正确目标 `~/.local/bin/`
- 修复已安装 binary（`~/.local/bin/nexus`）找不到 `skills/builtin/` 导致 `/skill` 子菜单为空的问题
- `reinstall` 脚本同步清理 `~/.local/bin/skills/`

#### RAG 索引安全防护（跨平台）

修复在系统根目录或非项目目录运行 nexus 时 RAG 会扫描整个文件系统的严重 bug。

新增三道防线：

- **系统路径拦截**（平台感知）：
  - macOS / Linux：拦截 `/`、`/System`、`/Library`、`/Applications`、`/usr`、`/opt`、`/home`、`/root`、`/media`、`/mnt`、`/boot`、`/snap` 等系统级目录
  - Windows：拦截裸盘符（`C:\`、`D:`）及 `Windows\`、`Program Files\`、`Program Files (x86)\`、`ProgramData\`、`Users\Public\` 等系统目录
- **家目录保护**：`$HOME`（Unix）/ `%USERPROFILE%`（Windows）本身被阻断，防止索引整个用户目录
- **项目标记检测**：目录内必须存在至少一个项目标记文件（`.git` / `package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` / `pom.xml` / `Makefile` 等）才允许建立 RAG 索引；否则静默跳过，以无 RAG 模式启动
- **最大深度限制**：递归深度上限 8 层（`MAX_DEPTH = 8`），作为最后一道防线

#### CI 构建管线

- 定位并修复 bun 1.2.12 的 `--linker hoisted` 模式下 `node_modules/` 文件 0 字节问题（native linker 使用虚拟 FS 存根，bundler 无法读取 `package.json`）
- 升级 CI bun 镜像至 `oven/bun:latest`（与本地 1.3.13 匹配），修复 workspace 包解析和 `ink` 模块解析
- 修复 CI 缓存策略：改为缓存 bun 全局包缓存 `~/.bun/install/cache/`，避免跨 linker 模式的存根污染
- 首次完整跑通 GitLab Release + npm publish 全流程，`@liusong-ai/nexus@1.9.0` 已发布

---

## [1.9.0] - 2026-04-25

### Added

#### `nexus index` — 手动重建 RAG 索引

新增 `nexus index` CLI 命令与 `/index` TUI 斜杠指令，支持对当前工作区做全量 RAG 重建，无需重启 TUI。

- `nexus index`：终端命令，扫描工作区 → 构建 BM25 → 生成嵌入（若已配置嵌入模型），实时打印 `Embedding: N/total` 进度，完成后写入磁盘缓存
- `/index`（TUI 内）：触发 `onReindex` — 将 BottomBar 状态切换为 `rag:N/total` 进度，完成后恢复 `rag:vec` 或 `rag:bm25`
- `nexus help` 已更新以显示 `index` 命令

#### Session 恢复 — `/sessions <n>`

`/sessions` 指令现在支持按编号恢复历史会话：

- `/sessions`：列出最近 10 条会话，末尾显示 "Type /sessions <n> to restore"
- `/sessions 2`：清空当前对话，将第 2 条历史会话的所有 user/assistant 消息注入 store，切换 `sessionId` 使后续保存延续该会话，最后显示确认系统消息
- 新增 `loadSessionById(id)` 至 `sessions.ts`
- 提取 `dispatchSystemMessage()` 辅助函数，消除重复的事件分发样板

#### 多模型自动路由 — `classifyQueryProfile`

在 `@nexus-v1/model-routing` 新增 `classifyQueryProfile(text: string): ModelProfile`：

- 对用户查询文本做关键词评分，自动选择最匹配的模型 profile
- `coder`：代码块、文件扩展名、动词（implement / fix / debug / refactor …）
- `planner`：规划类关键词（plan / outline / roadmap / steps …）
- `summarizer`：解释类请求（summarize / explain / what is …）
- `fast-checker`：短查询（< 45 chars）+ 验证类动词（check / verify …）
- 需 ≥ 2 个信号才能赢得分类，否则回退 `fallback-general`
- **TUI**：`/chat` 模式下每次提交前自动分类；`/plan` / `/agent` 模式尊重用户显式选择
- **`agent.delegate` 工具**：未指定 profile 时也自动分类子任务
- `config/runtime.example.json` 新增 `fast-checker` profile 示例

#### `nexus run` 非交互模式全面升级

`nexus run` 完成管道友好改造，适用于脚本和 CI 场景：

| 用法 | 效果 |
|------|------|
| `nexus run "问题"` | 响应文本 → stdout；[tool]/[task] 元数据 → stderr |
| `echo "..." \| nexus run` | 自动从 stdin 读取（检测非 TTY） |
| `nexus run -` | 显式从 stdin 读取 |
| `nexus run --quiet "..."` | 只输出最终回答 |
| `nexus run --output json "..."` | 逐行 JSON 事件（适合 `jq` 管道） |
| `nexus run --mode agent "..."` | 强制指定模式（否则自动分类） |
| `nexus run --readonly "..."` | 只允许只读工具 |

其他改进：
- 自动 profile 分类（与 TUI 逻辑一致）
- BM25 RAG 支持（加载磁盘缓存或快速重建，不做嵌入）
- 非交互模式下权限升级自动拒绝（`resolvedBy: "system"`）
- 失败时 `process.exit(1)`，返回非零退出码

---

## [1.8.1] - 2026-04-24

### Changed

#### RAG 增量缓存更新

- `CacheMeta` 新增 `fileMtimes: Record<string, number>` —— 按文件粒度记录 mtime，替代全局 `builtAt` 失效策略（`CACHE_VERSION` 升至 3）
- `saveIndexCache`：存档时对每个被索引的文件做 `fs.stat`，快照其 mtime
- `loadIndexCache`：
  - 对比当前文件 mtime 与缓存记录，识别变更/新增/删除文件（`affectedFiles`）
  - 若无变化：全量缓存命中，直接读 `vectors.bin`，零网络请求
  - 若有变化：保留未受影响文件的 chunk 及对应向量，对变更文件重新 chunk，重新分配 ID，重建 BM25；新 chunk 标记为待嵌入
- `embedIndex`：从 `index.vectors.length` 处开始，仅 embed 尚未有向量的 chunk（支持增量补嵌）
- CLI 触发条件：从 `!ragIndex.vectors` 改为 `vectors.length < chunks.length`，支持部分向量场景

**效果**：修改 1 个文件后重启，仅重新 embed 该文件的 chunk（通常 < 10 秒），其余向量直接复用，无需全量重建。

---

## [1.8.0] - 2026-04-24

### Added

#### RAG Phase C：原生 TypeScript RAG 系统

新增 `@nexus-v1/rag-index` 包，提供完整的本地 RAG 能力，不依赖任何 Python 服务。

**新包 `V1/packages/rag-index/`**

- `collectFiles(root)`：递归收集工作区代码文件（跳过 node_modules / .git / dist 等，支持 30+ 扩展名，上限 3000 文件）
- `chunkFile(rel, content, startId)`：60 行窗口 / 10 行重叠，生成带行号的 `RagChunk`
- `buildBm25(chunks)`：BM25 倒排索引（Map<term, Map<chunkId, tf>>），camelCase / snake_case 拆词
- `buildRagIndex(root)`：全量扫描 + BM25 构建，纯同步、无网络依赖
- `createEmbedFn(config)`：调用 LM Studio `/v1/embeddings` 接口（OpenAI 兼容格式）
- `embedIndex(index, embed, modelId)`：批量 32 个 chunk，后台异步嵌入，不阻塞启动
- `saveIndexCache` / `loadIndexCache`：磁盘持久化（`meta.json` + `chunks.json` + 二进制 `vectors.bin`），mtime 检测自动失效
- `retrieveChunks(index, query, topK, embed?)`：优先余弦相似度检索，fallback BM25
- `formatChunksForPrompt(chunks, maxChars)`：格式化为 `// file:line-line\ncode` 块，注入系统 prompt

**CLI 集成（`apps/cli`）**

- 启动时加载/构建 RAG 索引（先尝试磁盘缓存，缓存失效则重建 BM25 索引）
- 若配置了 LM Studio 嵌入模型（默认 `text-embedding-nomic-embed-text-v1.5`），后台异步生成向量并持久化
- 每次用户提问前检索 Top-8 相关 chunk，注入系统 prompt `# Relevant Code (semantic search)` 节
- 支持通过 `embeddingModelId` 字段配置自定义嵌入模型 ID

**查询引擎**

- `QueryExecutionContext` 新增 `ragContext?: string` 字段
- `buildSystemPrompt` 将 RAG 检索结果注入 prompt（优先余弦，fallback BM25）

### Changed

- `services` 包 `RuntimeConfigDocument` 新增 `embeddingModelId?: string` 配置字段
- 路线图更新：Phase C 状态从"规划中"更新为"已实施"

---

## [1.7.5] - 2026-04-24

### Added

#### RAG Phase A：Workspace Map 注入

- TUI 启动时调用 `buildWorkspaceMap(cwd)` 递归扫描当前工作目录，生成结构化文件树（含文件大小）
  - 自动跳过 `node_modules` / `.git` / `dist` / `.next` / `build` / `__pycache__` 等噪音目录
  - 目录优先、文件次之，各自字母排序
  - 字符预算上限 8000 字符 / 最大深度 6 层，超出自动截断
- `QueryExecutionContext` 新增 `workspaceMap?: string` 字段
- `buildSystemPrompt` 将 workspace map 注入系统 prompt（`# Workspace File Map` 节），紧接在工具列表之后
- `createQueryEngine` 调用侧透传 `workspaceMap`

**效果**：模型启动即知晓完整项目结构，可直接 `file.read` 目标文件，不再盲目 `file.grep` / `workspace.list` 探索，显著减少无效轮数。

### Changed

- 路线图更新：确认 V1 定位为**独立发行版**，不依赖 Python 后端
  - RAG Phase C（原生 TS RAG）优先级提升为 P0
  - RAG Phase B（Python API 桥接）降级为可选过渡方案

---

## [1.7.4] - 2026-04-24

### Fixed

#### 工具输出架构重构（模型可见内容与 UI 展示分离）

- `ToolResult` 新增 `output?: string` 字段，专门供模型在对话上下文中读取；`summary` 保持简短，仅用于右侧工具面板展示
- 引擎优先使用 `execution.result.output ?? summary` 注入对话，上限从 3000 字符提升到 **20,000 字符**
- `file.read`：`summary = "Read X (N chars)"`，`output = 完整文件内容`（引擎按 20k 截断）
- `workspace.list`：`summary = "Listed . (N entries)"`，`output = 按行列出所有条目`
- `workspace.describe`：`summary = "Workspace root: /..."`, `output = 包含完整条目列表`
- `file.grep`：`summary = "Found N match(es)"`，`output = 最多 100 条匹配行（path:line: text）`
- `shell.run`：`summary = "Command completed/failed: ..."`, `output = 完整 stdout + stderr`

---

## [1.7.3] - 2026-04-24

### Fixed

#### 工具结果内容注入（P0 — 模型无法读取文件）

- `file.read` summary 现在包含实际文件内容（最多 6000 字符，超出自动截断并提示使用 file.grep）
  - 修复前：模型只能看到 `"Read index.html (721 chars)."` → 不知道内容 → 不断 grep → 耗尽轮数
  - 修复后：模型直接在 tool result 中读到文件内容，可正常创建/修改文件
- `workspace.list` summary 现在列出所有可见条目（`./: file1  dir/ file2`）
- `file.grep` summary 现在包含最多 30 条匹配行（`path:line: content`）

#### TrustGate UX

- 默认选中项从 "session only" 改为 "Trust permanently"：首次访问目录时直接按 Enter 即可永久信任，不再每次重启都弹确认框
- TrustGate unmount 时调用 Ink 的 `clear()` 方法正确擦除渲染内容，并用 `\x1b[3J\x1b[2J\x1b[H` 清除 scrollback

---

## [1.7.2] - 2026-04-24

### Fixed

#### Ctx 压缩 UI 同步（ctx bar 不再长期红色 100%）

- `compressConversation` 改为 async generator，压缩完成后 yield `system.notice { code: "context.compressed" }`
- `state-store` reducer 新增 `"system.notice"` case：接收到压缩事件后裁剪 `state.messages`
  - 保留所有 `system` role 消息 + 最近 8 条 `user`/`assistant` 消息（4 轮对话）
  - `BottomBar` 重新计算 `messageChars` 后 ctx% 自动回落到正常水位
- `createQueryEngine` 调用侧新增 `contextLengthTokens` 传参（从 `kernel.container.config` 读取）
  - 引擎内部 `CTX_WINDOW_CHARS` 现在正确使用用户配置的 context 长度，不再硬编码 32k

---

## [1.7.0] - 2026-04-24

### Added

#### Skill 系统（从旧 Python Nexus 迁移）

- 新增 `apps/cli/src/skills.ts`：skill 加载器
  - 解析 `.md` 文件 YAML 前置元数据（name / description / persona / tags / expose）
  - 支持内置目录（打包二进制侧 `skills/builtin/`）+ 用户自定义目录（`~/.config/nexus-v1/skills/`）
  - 编译二进制模式下通过 `process.execPath` 定位 skills 目录（绕过 Bun 虚拟文件系统 `$bunfs/root`）
- 内置 skills：engineering（6）/ architect（3）/ qa（3）/ product（2）
  - 新增通用高级工程师 skill：`engineer`（以资深工程师视角处理任意工程问题）
- **Skill 二级子菜单 UX**：
  - 输入 `/` 只显示内置命令 + `/skill` 入口，不再把全部 skill 混入顶层列表
  - 选中 `/skill` → 输入框自动变为 `/skill `，补全列表切换为 skill 子列表
  - 输入 `/skill co` → 过滤出 `code-review` 等，选中即激活
  - `[skill-name]` 模式：输入框前缀显示激活的 skill，Esc 取消

#### Workspace 信任确认流程

- 新增 `apps/cli/src/trust.ts`：信任目录持久化模块
  - `isTrusted(dir)` — 检查目录是否在信任列表
  - `trustDir(dir)` — 写入 `~/.config/nexus-v1/trusted-dirs.json`
- 新增 `apps/cli/src/ui/TrustGate.tsx`：启动时信任确认界面
  - 选项：session 信任（本次会话，不保存）/ 永久信任（写配置）/ 退出
  - ↑↓ 导航，Enter 确认，Esc 退出
- TUI 启动时自动检查 `process.cwd()` 是否受信任，未信任则先显示确认界面

#### nexus.md 项目记忆

- TUI 启动时读取当前工作目录的 `nexus.md`
- 内容作为 `# Project Context` 追加到系统 prompt 末尾，每轮对话均保持注入
- 文件不存在时静默跳过，由用户手动创建维护（只读，不自动创建）
- `QueryExecutionContext` 新增 `projectContext?: string` 字段

#### file.write Heredoc 格式

- `parseToolInvocation` 支持新的 heredoc 格式，彻底规避 JSON 转义失败问题：
  ```
  /tool file.write {"path": "index.html"}
  <<<NEXUS
  ...原始文件内容，无需任何转义...
  NEXUS>>>
  ```
- 系统 prompt 更新：**强制要求**模型对所有多行文件写入使用 heredoc 格式
- 旧 JSON 单行格式仍然支持（向后兼容）

#### init 向导扩展

- 新增 context 窗口大小配置步骤（2k→256k，9 档预设）
- 新增 stream idle timeout 配置步骤（15/30/45/60/90/120s，6 档预设）
- `RuntimeConfigDocument` / `ResolvedConfig` 新增 `contextLengthTokens` 字段
- `BottomBar` ctx 进度条动态显示 `ctx/Nk`（如 `ctx/256k`）
- init 完成后自动 clear 屏幕再启动 TUI

### Fixed

#### file.write 失败自动重试

- `runToolInvocation`：`file.write` / `file.str_replace` 失败时等待 1 秒后自动重试一次
- 重试成功则继续正常 `tool.result` 流程，LLM 感知不到失败；重试仍失败才上报
- 根本原因：长时间模型生成（数十分钟）后的瞬时 I/O 失败不应强迫 LLM 重新生成内容

#### 流式输出稳定性

- 取消"整体请求超时"（300s）：只要 HTTP 响应已建立，取消 AbortController
- 新增 per-token 空闲超时（`STREAM_IDLE_TIMEOUT_MS`，默认 45s）：只在 token 停止产生时触发
- `MessagesPane` 流式显示时只展示末尾 8 行（`STREAM_TAIL_LINES`），长行从尾部截断保留最新内容
- 右侧 tool pane 使用 `flexShrink={0}` + 固定宽度，防止长行把 pane 挤出屏幕

#### 构建管线

- `bun run install-local` / `bundle` 现在自动同步 `apps/cli/src/skills/` → 二进制同级目录
- `copy-assets` 脚本同步 skills 目录到 `dist/`，开发模式（`bun run tui`）也不需要手动复制

### Changed

- `TopBar`：右上角显示当前模式 `[chat]` / `[plan]` / `[agent]`（accent 色）
- `IdleScreen`：显示当前工作目录路径
- `MessagesPane` 流式消息折叠行数（`STREAM_TAIL_LINES = 8`）、完成消息折叠行数（`COLLAPSE_LINES = 10`）

---

## [1.6.0] - 2026-04-24

### Added

#### TUI 会话持久化（Phase 6 P0-C）

- 新增 `apps/cli/src/sessions.ts`：会话序列化/反序列化模块
  - `generateSessionId()` — 每次 TUI 启动生成唯一会话 ID
  - `saveSession(id, messages)` — 序列化写入 `~/.local/share/nexus-v1/sessions/{id}.json`，从首条用户消息提取标题
  - `loadLastSession()` — 读取最近修改的会话文件
  - `listSessions(limit)` — 按 `updatedAt` 降序返回最多 N 条历史
- TUI 启动时自动恢复上次会话内容（所有消息标记 `completed: true`）
- 每次 `onSubmit` 完成后自动保存（不阻塞流式输出）
- 新增 `/sessions` 斜线命令：将最近 10 条会话以系统消息形式注入消息区

#### Review Pane 全屏重构

- `ReviewPane` 完整重写：
  - 使用 `useStdout()` 获取终端实际行数，diff 视口动态适应终端高度
  - 显示文件完整 diff（不再截断），无 unified diff 时退回 afterText 以 `+` 前缀展示
  - 新增虚拟滚动：`j`/`k` 按行滚动 diff 内容，右上角显示滚动百分比
  - `[`/`]` 切换文件并重置滚动偏移
  - diff 视图内显示完整文件路径
- `BottomBar` 审阅模式快捷键更新为 `j/k scroll · [/] file · a/r selected · A/R all`

#### Thinking Stream 状态行

- `AssistantTurn` 流式输出时顶部显示 `THINKING — ~N tokens · X.Xs`（token 数以 4 chars/token 估算）
- 流式完成后状态行消失，显示完整消息文本

#### 工具执行计时

- `ToolCallEntry` 新增 `startedAt: string`（来自 `tool.call` 事件时间戳）和 `completedAt?: string`（来自 `tool.result` / `tool.failed`）
- `ToolCard` pending 期间实时显示 elapsed 秒数；完成后显示总耗时（`Xms` 或 `X.Xs`）
- 新增 `useElapsed(active)` hook（100ms 精度）

#### IdleScreen & Prompt 优化

- `IdleScreen` 快速命令列表更新为实际可用命令：`/chat` `/agent` `/plan` `/theme` `/sessions` `/clear` `/help`
- `Prompt` 简化：去掉模式徽章和 round 边框，改为无边框 `❯ ask, plan, agent, or type /`

### Fixed

#### 工具死循环防护

- `query-engine` 新增 `MAX_TOTAL_TOOL_CALLS = 25` 硬上限：任务内累计工具调用超过 25 次直接终止，避免 LM Studio token 数飙升至数万导致 TUI 卡死
- 工具结果注入对话上下文前截断至 `MAX_TOOL_SUMMARY_CHARS = 3000`，附加 `[... truncated N chars]` 提示，防止大文件读取撑爆 context window

#### 长消息折叠

- `AssistantTurn` 对非最近 2 条的已完成消息超过 10 行时折叠，显示前 10 行 + `··· N more lines ···`，解决代码输出污染消息区问题

---

## [1.5.0] - 2026-04-23

### Added

#### IDE Bridge / API Server（Phase 5）

- 新增 `apps/api` 包：Bun HTTP 服务器，将 V1 查询引擎封装为 VS Code 扩展兼容的 REST+SSE API
- 默认监听 `http://localhost:7860`，可通过 `NEXUS_API_PORT` 环境变量覆盖
- 新增 `bun run serve` 根脚本启动 API 桥接服务

**HTTP 端点**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/v1/health` | 服务健康检查，返回版本、运行时配置 |
| GET | `/v1/models` | 列出已配置运行时中可用的模型 |
| GET | `/v1/nexus/probe` | 探测所有运行时模型的可达性 |
| POST | `/v1/nexus/chat` | Chat 模式：SSE 流，OpenAI-compatible delta 格式 |
| POST | `/v1/nexus/agent` | Agent 模式：SSE 流，V1 QueryEvent 格式 |
| POST | `/v1/nexus/plan` | Plan 模式：SSE 流，V1 QueryEvent 格式 |
| POST | `/v1/nexus/cancel` | 中止当前任务 |
| POST | `/v1/nexus/approve` | 批准/拒绝待审批工具调用 |
| POST | `/v1/nexus/review/apply` | 应用最近一次 review 的文件变更 |
| POST | `/v1/nexus/review/revert` | 撤销最近一次 review 的文件变更 |
| GET | `/v1/projects/health` | 项目路径健康检查（旧版 VS Code 扩展兼容） |

**设计要点**

- `workspace_root` 从请求体中读取，用于构建每请求的内核，工具操作限制在该目录内
- `require_approval: true` 时使用 `interactive` 权限策略，等待 `/v1/nexus/approve`；否则使用 `auto`
- Chat 模式 SSE 格式与旧版 VS Code 扩展兼容（`choices[0].delta.content`）
- Agent/Plan 模式直接发送 V1 QueryEvent JSON，VS Code 扩展需升级以处理新事件类型
- 所有响应附加 CORS 头，支持 VS Code webview 直接请求

---

## [1.4.0] - 2026-04-23

### Fixed

#### 工具调用对话格式修复（关键）

- Query Engine 工具结果注入方式从 `role: "tool"` 改为 `role: "user"` + `[tool-result: toolname]` 前缀
- 原因：OpenAI 格式的 `role: "tool"` 必须配合 `tool_calls` 数组使用，本地模型（LM Studio / Ollama）收到无 `tool_call_id` 的 tool 消息时会静默丢弃，导致模型在第 2 轮生成空响应、任务提前结束
- loop-detected / tool-error 注入同步修改为 `role: "user"`
- System Prompt CRITICAL RULES 重写：明确"有任务未完成时继续调工具"、"文件编辑必须先 read 再 write"的工作流

#### OpenAI-compatible 网关修复

- `stream()` 原先调用 `complete(stream: false)` 等待完整响应，改为真正的 SSE 流式解析（`stream: true`）
- 新增 5 分钟 fetch 超时（`AbortController`），解决本地大模型推理慢时 LM Studio 服务端超时断连问题
- `complete()` 同步新增 `AbortSignal.timeout(300_000)`

### Added

#### TUI 动画

- 新增 `apps/cli/src/ui/hooks.ts`：`useSpinner(active, fps)` + `useBlink(active, ms)` 两个动画 hook
- `AssistantTurn`：流式输出时光标 `▋` 以 530ms 周期闪烁
- `ToolCard`：工具执行中时静态 `●` 替换为 braille spinner（`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`，12fps）
- `ActivityStrip`：提交期间最新条目前追加 braille spinner 旋转前缀

#### 右侧 Task Panel

- 新增 `apps/cli/src/ui/TaskPanel.tsx`：固定 28 字符宽右侧面板
- 显示当前任务 lifecycle（active 时 spinner，completed/failed 时 glyph）和任务标题
- subtask 列表移入 Task Panel（running 子任务同样有 spinner）
- 主布局从纯垂直改为左右双栏（主列 `flexGrow=1` + 右侧 `TaskPanel`），有消息时显示
- 移除内联 `SubtaskStrip`，统一由 Task Panel 承载

#### Esc 中断流式输出

- `App.tsx` 新增 `onInterrupt()` prop，Esc 键检测提到 `if (submitting) return` 之前
- 流式输出期间按 Esc：调用 `generator.return()` 优雅终止 AsyncGenerator，`setSubmitting(false)` 恢复输入
- `index.ts` 用 `currentGenerator` ref 跟踪当前运行的 generator

#### `<think>` 推理链过滤

- `createOpenAICompatibleGateway` 新增 `makeThinkFilter()`：SSE 流式状态机过滤 `<think>...</think>` 块
- Qwen3 / DeepSeek-R1 等推理模型的思维链内容不再出现在消息面板，"thinking…" 动画期间正好对应模型思考阶段
- `complete()` 的非流式路径同步新增 `stripThinkBlocks()` 正则过滤

---

## [1.3.0] - 2026-04-23

### Added

#### TUI 补全

- 新增 `apps/cli/src/ui/SubtaskStrip`：子 Agent 运行状态面板（◌ running / ✓ completed / ✗ failed），`agent.delegate` 执行期间实时更新
- 新增 `apps/cli/src/ui/HelpPane`：`/help` 斜线命令触发快捷键参考面板（Slash Commands / Approval / Review / Global），任意键关闭
- `/help` 从"转发给模型"改为 TUI 层直接处理，显示本地键盘参考

#### BottomBar ctx 进度条

- ctx 显示从文字百分比升级为图形进度条：`ctx ████░░░░░░░░ 30%`
- 进度条宽度 12 格，`█` / `░` 字符，三色状态：
  - `< 70%` → accent（蓝）
  - `70–89%` → warn（黄）
  - `≥ 90%` → danger（红）
- ctx 计算从 `messageCount / 20` 改为实际消息字符数 / 32000（系统提示开销 +1500 chars）

#### Context 自动压缩

- Query Engine 在每轮开始前检测 conversation 字符数
- 超过 80%（25600 chars）时自动触发压缩：
  - 保留：system prompt + 最近 4 条消息
  - 对旧消息调用模型生成 4–6 句摘要
  - 失败时回退到静态截断提示
  - TUI 显示 `classifying · Context window full — compressing…`
- `CTX_WINDOW_CHARS = 32_000`，`CTX_KEEP_RECENT = 4`，常量可调整

#### 工具循环检测

- Query Engine 新增指纹追踪：`toolName + 排序后 JSON args` 作为调用指纹
- 同一指纹第二次出现时：跳过执行，注入 `[loop-detected]` 消息强制模型直接回答
- 根本解决"相同工具相同参数重复调用导致 `tool-loop-limit`"问题

#### System Prompt 强化

- 新增三条 CRITICAL RULES（加粗，优先于其他规则）：
  1. 每次工具结果返回后必须回答用户或调用**不同**工具
  2. 绝对不能用相同参数重复调用同一工具
  3. 有足够信息时立刻停止调工具写回答
- 每轮动态注入剩余轮次提示：`Rounds remaining: N. If this is low, write your final answer NOW.`
- 示例更新，包含 `file.grep` 用法

#### CLI 工具链

- 新增 `nexus init`：交互式首次配置向导
  - Step 1：选择 runtime（LM Studio / Ollama / OpenAI / OpenAI-compatible / MLX）
  - Step 2：配置 Base URL / API Key（含探测提示）
  - Step 3：probe 运行时 → 列出可用模型 → 选择默认模型
  - 输出 `~/.config/nexus-v1/runtime.json`
- 新增 `nexus --help` / `nexus help` / `nexus -h`：显示命令列表
- Config 搜索路径新增 `~/.config/nexus-v1/runtime.json`（用户级，优先于 cwd 相对路径）
- 无配置启动时友好提示引导用户执行 `nexus init`
- `nexus` 系统命令注册至 `~/.local/bin/nexus`（替换旧 Python CLI）

#### 打包与分发

- 新增 `bun run bundle`：编译独立可执行二进制 `bin/nexus`（macOS arm64，~61MB，无需 Bun/Node 环境）
- 新增 `bun run install-local`：一键 bundle + 安装到 `~/.local/bin/nexus`
- 新增 `stubs/react-devtools-core` workspace 包（ink dev 依赖生产构建 stub）
- `bin/nexus` 加入 `.gitignore`

### Changed

- `BottomBar` props：ctx 计算逻辑内移，不再依赖外部 `messageCount` 做进度估算
- `App.tsx`：新增 `showHelp` 状态，`/help` 命令在 TUI 层拦截，不转发给模型
- `query-engine` tool loop：`buildSystemPrompt` 新增 `roundsLeft` 参数，每轮动态更新系统提示
- `README.md`：全量重写为 TUI 操作手册（快速入门 / CLI 命令 / TUI 键盘参考 / 工具列表 / 打包分发）

---

## [1.2.0] - 2026-04-23

### Added

#### TUI 完整界面还原
- 新增 `packages/design-system`：midnight 主题完整 token（bg/fg/accent/success/warn/danger/addition/deletion 等）+ glyph 词汇表（❯ ◌ ◇ ● ✓ ✗ ▲ ⎇ ▋）
- 新增 `apps/cli/src/ui/TopBar`：NEXUS 标题栏 + 版本 + 项目路径 + ⎇ branch + 模型 ID + 任务状态 + 会话 ID
- 新增 `apps/cli/src/ui/BottomBar`：上下文自适应快捷键（idle/streaming/approval/review 四态）
- 新增 `apps/cli/src/ui/Prompt`：模式色彩输入框（chat=cyan / plan=yellow / agent=green）+ 流式占位
- 新增 `apps/cli/src/ui/IdleScreen`：ASCII NEXUS 欢迎界面 + 快速命令网格
- 新增 `apps/cli/src/ui/MessagesPane`：用户 / 助手消息 + ToolCard 工具调用卡片（●/✓/✗ 状态）
- 新增 `apps/cli/src/ui/PermissionGate`：权限审批双边框弹窗（Y/T/S/W/N 五种选项）
- 新增 `apps/cli/src/ui/ReviewPane`：文件列表 + 12 行 diff 预览（+/- 颜色区分）
- 新增 `apps/cli/src/ui/ActivityStrip`：任务运行时实时显示最近 2 条 activity 条目

#### Query Engine 增强
- 新增系统 prompt 动态生成（`buildSystemPrompt`）：包含可用工具列表、调用格式、示例
- 支持 JSON 格式工具调用：`/tool name {"key": "value"}`，兼容旧空格分隔格式
- **工具错误恢复**：工具不存在 / 权限拒绝 / 执行失败时，将错误上下文作为 `role: "tool"` 消息回传给模型，继续对话而非直接终止
- `maxRounds` 按 mode 动态调整：`agent` 模式 8 轮，其余 5 轮
- 系统 prompt 中加入 `agent.delegate` 示例和使用说明

#### 工具扩展
- `workspace.list`：列出工作区目录条目
- `file.grep`：跨工作区文件文本搜索
- 补全已有工具集：`file.read` / `file.write` / `file.str_replace` / `shell.run`

#### Model Routing 与 Runtime 可用性
- `selectBestRouting()`：每次 submit 前按 default → 其余顺序探测可用 runtime，结果缓存 30 秒
- 探测失败时自动 fallback 到下一个可用 runtime，`RoutingDecision.fallbackFrom` 记录来源
- `runtimeLabel` 动态从实际路由取值

#### 新 Runtime Adapter
- `createOllamaAdapter()`：使用 Ollama 原生 `/api/chat` 流式 NDJSON + `/api/tags` 模型列表
- `createMLXAdapter()`：`mlx_lm.server` OpenAI-compat 端点，带 MLX 能力声明（Apple Silicon）
- `listRuntimeModels` 自动按 runtime kind 分流（Ollama → `/api/tags`，其余 → `/v1/models`）

#### State Store 扩展
- `ActivityEntry` 类型 + `activityLog`（max 30）：记录 task 状态转换、工具调用、工具结果、错误
- `SubtaskState` 类型：子任务状态字段就绪（为多 Agent 阶段准备）
- `ToolCallEntry` 追踪工具调用全生命周期（pending / ok / failed）
- `task.created` 时重置 `activityLog` 和 `subtasks`

#### Multi-Agent SubAgent 最小闭环
- `agent.delegate` 工具：主 Agent 可调用 `{"task": "...", "model": "optional-id"}` 将子任务派给子 Agent
- 子引擎使用隔离 tool registry（不含 `agent.delegate`，防止无限递归）
- 子引擎运行在 `policyMode: "auto"`（无交互审批）
- 子 Agent 结果（最多 500 字符）注入主对话继续推进

#### TUI 交互增强
- 模式切换：`/chat` `/plan` `/agent` 斜线命令
- 权限审批 scoped allow：`Y`（once）/ `T`（task）/ `S`（session）/ `W`（workspace）/ `N`（deny）
- Review 逐项操作：`j/k` 导航，`a/r` 处理选中项，`A/R` 处理全组
- `onClear` 回调重置 store 到初始状态

### Changed

- `App.tsx` 完整重写：`modelId` / `runtimeLabel` / `onClear` prop 接入，模式状态完整线路
- `query-engine` tool loop：失败路径从"直接 `task.failed`"改为"回传错误上下文，继续轮次"
- CLI 入口：统一注册 LM Studio / OpenAI-compat / Ollama / MLX 四种 adapter

---

## [1.0.0] - 2026-04-22

### Added

#### V1 Documentation Foundation
- Created a dedicated `V1/docs/` document set for the new TypeScript-first rewrite
- Added V1 background, product plan, design system, event protocol, task state, permission model, bootstrap/runtime, tool system, state store, services layer, terminal UI architecture, review model, plugin SDK, multi-agent orchestration, sandbox model, model routing, ADR index, and implementation roadmap documents
- Added a `V1/docs/README.md` index with reading order and implementation priority

#### V1 Project Structure
- Created the repository-root `V1/` workspace so the next-generation project can evolve independently from the current Python-based Nexus runtime
- Added an initial monorepo scaffold:
  - `V1/apps/cli`
  - `V1/packages/types`
  - `V1/packages/event-protocol`
  - `V1/packages/task-state`
  - `V1/packages/query-engine`
  - `V1/packages/tool-runtime`
  - `V1/packages/permission-pipeline`
  - `V1/packages/project-routing`
  - `V1/packages/review-model`
  - `V1/packages/services`
  - `V1/packages/design-system`
- Added root workspace files:
  - `V1/package.json`
  - `V1/tsconfig.base.json`
  - `V1/tsconfig.json`
  - `V1/.gitignore`

#### V1 Architecture Direction
- Formalized V1 as a new project rather than an in-place rewrite of the current Nexus codebase
- Established multi-agent collaboration powered by multiple local LLMs as a first-class V1 differentiator
- Defined V1 phase ordering so implementation starts from contracts and runtime layers before UI-heavy work

#### Phase 1 Contract Implementation
- Implemented first-pass TypeScript contracts for:
  - `types`
  - `event-protocol`
  - `task-state`
  - `permission-pipeline`
  - `review-model`
  - `project-routing`
  - `tool-runtime`
  - `model-routing`
- Added a typed `QueryEngine` execution contract and event emission skeleton

#### Phase 2 Runtime Skeleton
- Added `@nexus-v1/services` runtime contracts:
  - `ModelGateway`
  - `ProviderAdapter`
  - `RuntimeRegistry`
  - mock gateway factory
- Added runtime configuration structures and starter config files:
  - `RuntimeConfigDocument`
  - `V1/config/runtime.json`
  - `V1/config/runtime.example.json`
- Added an OpenAI-compatible adapter skeleton for:
  - `lmstudio`
  - `openai-compatible`
- Added service-layer runtime diagnostics:
  - model listing
  - runtime probing
  - error classification for unreachable/misconfigured runtimes
- Added bootstrap-time config compatibility:
  - `V1/config/runtime.json`
  - fallback import from legacy `config/nexus.yaml` backend settings
- Added direct `apiKey` support in V1 runtime descriptors for local OpenAI-compatible runtimes such as LM Studio
- Added `@nexus-v1/bootstrap-runtime`:
  - bootstrap request
  - runtime container
  - runtime kernel
  - doctor report
- Extended the V1 CLI skeleton with:
  - `doctor`
  - `models`
  - `ping`
  - config loading
  - default runtime selection
  - mock/real runtime fallback path
  - runtime model listing
  - probe-before-ping behavior

#### Build And Validation
- Removed `baseUrl`-driven TypeScript path resolution in favor of workspace package exports/types resolution
- Verified the V1 workspace now passes the first `tsc -b` build
- Exercised the CLI runtime commands:
  - `doctor`
  - `models`
  - `ping`
- Confirmed the current failure mode for unavailable local runtimes is now surfaced as structured network-unreachable diagnostics rather than raw crashes
- Standardized the V1 workspace on Bun for local developer commands:
  - `bun run doctor`
  - `bun run models`
  - `bun run ping`
  - `bun run tui`
- Confirmed Bun can execute the built CLI end-to-end with current workspace package resolution

#### Phase 3 State Skeleton
- Added `@nexus-v1/state-store`
- Added first-pass app/session/task/review store model
- Added event-driven state reduction for:
  - session start/restore
  - task creation/state
  - assistant message stream
  - review changes
- Added a unified focus target enum to support the future TUI shell
- Added the first React + Ink terminal shell:
  - header
  - messages section
  - review section
  - composer placeholder
  - status line
- Upgraded the TUI shell from static layout to first interactive flow:
  - local composer input buffer
  - Enter-to-submit behavior
  - query execution through `@nexus-v1/query-engine`
  - store updates driven by emitted query events
  - live terminal re-render from `state-store`
- Expanded the TUI shell with:
  - `Task strip`
  - `Messages`
  - `History`
  - `Review changes`
  - `Approval`

#### Bottom-Layer Agent Loop
- Added the first real `tool-runtime` execution chain:
  - tool registry
  - permission request model
  - permission decision
  - tool execution report
- Added the first real `permission-pipeline` policy evaluator with:
  - `readonly`
  - `interactive`
  - `auto`
  - `custom`
- Extended `query-engine` with the first explicit tool path:
  - `/tool ...` parsing
  - `tool.call`
  - `permission.request / resolved`
  - `tool.result`
  - `review.changes`
- Added initial built-in workspace tools:
  - `workspace.describe`
  - `workspace.write-note`
- Added CLI `run` mode for non-TUI task execution and bottom-layer validation
- Added the first interactive approval loop in the TUI:
  - `Y` allows
  - `N` denies
- Added the first minimal review loop in the TUI:
  - `A` accepts review changes
  - `R` reverts newly-created file changes
- Extended the real tool layer with:
  - `file.read`
  - `file.write`
  - `file.str_replace`
  - `shell.run`
- Extended `review-model` from data structures into a first real workflow:
  - filesystem-backed `applyReviewGroup()`
  - filesystem-backed `revertReviewGroup()`
  - existing-file restore using captured `beforeText`
  - new-file deletion using `isNewFile`
- Extended `permission-pipeline` with:
  - `PermissionScope`
  - override keys
  - override-aware evaluator creation
  - timeout-aware request model
- Extended `query-engine` with:
  - tool failure → `tool.failed` / `task.failed`
  - model-output `/tool ...` detection
  - first bounded multi-round tool loop
  - tool-result feedback reinjected as `tool` conversation messages
- Extended the interactive approval flow in the TUI with scoped allow actions:
  - `Y` → allow once
  - `T` → allow for task
  - `S` → allow for session
  - `W` → allow for workspace
  - `N` → deny
- Extended the real workspace/file tool layer with:
  - `workspace.list`
  - `file.grep`
- Extended the review flow from whole-review actions into selected-item review:
  - `j / k` to navigate review items
  - `a / r` to apply or revert the selected item
  - `A / R` to apply or revert the full review
- Improved `review-model` and `state-store` coordination so partial review actions keep remaining items active instead of clearing the whole review group

### Changed

#### Versioning
- Set the initial V1 workspace version to `1.0.0`
- Aligned `V1/` root and all Phase 0 package manifests to the same `1.0.0` baseline

#### README
- Updated `V1/README.md` to reflect that Phase 0 scaffolding already exists and V1 is now beyond the planning-only stage
- Updated `V1/README.md` again to reflect active Phase 1/Phase 2 progress
- Updated `V1/README.md` and the implementation roadmap to reflect that bottom-layer work now has:
  - a first tool loop
  - a first permission loop
  - a first interactive approval/review loop in the TUI
