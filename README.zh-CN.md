# Nexus

[English](README.md)

Nexus 是一个以 TypeScript 为核心的本地 AI 编程助手。完全运行于本地模型（LM Studio、Ollama、MLX），无任何云依赖。功能包括：全功能终端 UI、多轮工具执行、基于 RAG 的代码库检索、多智能体委派、会话管理以及权限/审核工作流。

> **Python V0** 原型已归档至 [`archive/`](archive/)，仅供参考。所有活跃开发均在当前 TypeScript 项目进行。

---

## 快速开始

### 1. 前置依赖

- [Bun](https://bun.sh) 运行时（`curl -fsSL https://bun.sh/install | bash`）
- 本地模型服务 —— 默认使用 LM Studio，地址 `http://localhost:1234/v1`
- Node 18+（仅 TypeScript 语言服务器需要，其余均由 Bun 处理）

### 2. 安装依赖并构建

```zsh
bun install
bun run build
```

### 3. 首次配置

```zsh
nexus init
```

交互式向导将引导你：
1. 选择运行时：LM Studio / Ollama / OpenAI 兼容 / MLX
2. 配置 Base URL 和 API Key
3. 探测运行时并列出可用模型
4. 选择默认模型
5. 将配置写入 `~/.config/nexus-v1/runtime.json`

随时运行 `nexus init` 修改配置。

### 4. 安装并启动

```zsh
# 方式 A — 预编译二进制（推荐，目标机器无需 Bun）
curl -fsSL https://gitlab.arnas.fun/lsproject/applications/nexus/-/raw/main/install.sh | sh

# 方式 B — npm（需要 Bun 运行时）
npm install -g @liusong-ai/nexus

# 方式 C — 从源码构建
bun run install-local

# 启动终端 UI
nexus
```

---

## CLI 命令

| 命令 | 说明 |
|------|------|
| `nexus init` | 首次配置向导 |
| `nexus` / `nexus tui` | 启动终端 UI |
| `nexus run "问题"` | 在不进入 TUI 的情况下执行单次查询 |
| `nexus index` | 重建当前工作区的 RAG 索引 |
| `nexus doctor` | 运行时健康检查与连通性探测 |
| `nexus models` | 列出所有已配置的运行时及其模型 |
| `nexus ping` | 探测默认模型端点 |

### nexus run — 非交互模式

`nexus run` 专为脚本和 CI 管道设计。助手输出写入 `stdout`，工具/任务元数据写入 `stderr`，不污染管道。

```zsh
nexus run "解释这个代码库"
nexus run --quiet "总结 README.md"
nexus run --output json "列出所有 API 端点" | jq .
nexus run --mode agent "修复失败的测试"
nexus run --readonly "这个函数是做什么的？"
echo "解释认证流程" | nexus run
cat issue.txt | nexus run --quiet
```

| 参数 | 说明 |
|------|------|
| `--quiet`, `-q` | 只输出最终回答（不显示 `[tool]`/`[task]` 行） |
| `--output text\|json` | `text` 流式输出响应（默认）；`json` 逐行输出 JSON 事件 |
| `--mode chat\|agent\|plan` | 覆盖自动检测的模式 |
| `--readonly` | 只允许只读工具（适合不可信管道） |

未传入文本且 stdin 不是 TTY 时，自动从 stdin 读取。传入 `-` 可强制 stdin 模式。

---

## 构建命令

在仓库根目录执行：

```zsh
bun run build          # TypeScript 编译（tsc -b）
bun run check          # 仅类型检查（不输出文件）
bun run tui            # 构建 + 启动 TUI（开发模式）
bun run serve          # 构建 + 启动 API 桥接服务（http://localhost:7860）
bun run doctor         # 构建 + 显示运行时健康状态
bun run models         # 构建 + 列出模型
bun run bundle         # 构建 + 编译独立二进制 → bin/nexus
bun run install-local  # 打包 + 安装到 ~/.local/bin/nexus
bun run reinstall      # 全量清理重建 + 重新安装（升级后使用）
bun run clean          # 删除 dist/ 和 *.tsbuildinfo 文件
```

**全量重装**（升级或重大变更后使用）：
```zsh
bun run reinstall
```
此命令会删除旧二进制、全量清理重建并安装新版本。

---

## TUI 界面布局

```
┌─ TopBar ────────────────────────────────────────────────────────┐
│ NEXUS  v1.9.0  ~/workspace/nexus  ⎇ main  [mode]  model  sess  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  消息列表 / 空闲界面 / 帮助面板 / 权限面板 / 审核面板            │
│                                                                 │
│  ↳ 子智能体  （agent.delegate 运行时显示）                       │
│  │ ◌ 子任务标题 [model]                                          │
│                                                                 │
│  活动日志（最近 2 条事件）                                        │
│  │ 事件内容                                                      │
│                                                                 │
├─ Prompt ────────────────────────────────────────────────────────┤
│ ❯ 在此输入                                                       │
├─ BottomBar ─────────────────────────────────────────────────────┤
│ [/] 命令  [?] 帮助  [^C] 退出          rag:vec  ctx/8k ████ 12% │
└─────────────────────────────────────────────────────────────────┘
```

**BottomBar** 显示：
- 上下文相关的按键提示（审核/流式/权限模式下自动切换）
- **RAG 状态徽标**：`rag:bm25`（仅关键词）· `rag:240/1200`（嵌入进行中）· `rag:vec`（语义搜索就绪）
- **上下文窗口进度条**：70% 变黄，90% 变红

---

## 模式

在提示符处使用斜杠命令切换。**chat 模式**下，每次查询会自动分类以选择最佳模型 profile。

| 命令 | 模式 | 行为 |
|------|------|------|
| `/chat` | 对话（默认） | 对话式 —— 每次查询自动路由到最匹配 profile |
| `/plan` | 规划 | 分析与规划，工具使用受限 |
| `/agent` | 智能体 | 完整多轮工具循环（最多 8 轮） |

提示符颜色反映当前模式：**青色** chat · **黄色** plan · **绿色** agent

---

## 斜杠命令

| 命令 | 功能 |
|------|------|
| `/chat` `/plan` `/agent` | 切换模式 |
| `/model` | 运行时切换活跃模型 |
| `/theme` | 循环切换主题：midnight · nord · ember · smoke |
| `/sessions` | 列出最近会话 |
| `/sessions <n>` | 恢复第 n 条历史会话 |
| `/index` | 重建当前工作区 RAG 索引 |
| `/skill` | 使用技能模板 |
| `/clear` | 清空对话，返回空闲界面 |
| `/help` | 显示键盘快捷键参考 |

输入 `/` 即可看到带描述的建议列表。使用 ↑↓ 或 Tab 导航，Enter 确认。

---

## 会话管理

Nexus 自动将每次对话保存到 `~/.local/share/nexus-v1/sessions/`。

```
/sessions          → 列出最近 10 条会话（含时间戳和标题）
/sessions 2        → 恢复第 2 条会话（重放所有消息，后续保存延续该会话）
```

恢复会话后，完整的历史消息将注入对话存储，并作为后续所有查询的上下文。

---

## 键盘快捷键

### 普通输入

| 按键 | 功能 |
|------|------|
| Enter | 提交消息 |
| Esc | 清空当前输入 / 取消活跃技能 |
| ↑ / ↓ | 导航斜杠命令建议列表 |
| Tab | 接受高亮建议 |
| Ctrl+C | 退出 Nexus |

### 权限审批模式

工具调用需要权限时，界面会出现审批面板：

| 按键 | 功能 |
|------|------|
| Y | 允许**一次** |
| T | 允许本**任务** |
| S | 允许本**会话** |
| W | 允许本**工作区**（持久化到磁盘） |
| N | 拒绝 |

### 审核模式

文件写入后，审核面板显示 diff。导航并接受/还原：

| 按键 | 功能 |
|------|------|
| j / k | 滚动 diff 内容 |
| [ / ] | 上/下一个文件 |
| a / r | 应用/还原选中文件 |
| A / R | 应用/还原全部 |

---

## 工具列表

| 工具 | 功能 |
|------|------|
| `workspace.describe` | 描述工作区根目录和顶层内容 |
| `workspace.list` | 列出子目录内容 |
| `file.read` | 读取文件（完整内容注入模型上下文） |
| `file.write` | 写入文件（触发审核） |
| `file.str_replace` | 替换文件内指定文本（触发审核） |
| `file.grep` | 在工作区文件中搜索模式 |
| `shell.run` | 在工作区内执行 shell 命令 |
| `agent.delegate` | 将子任务委派给子智能体 |

所有文件和 shell 工具仅在工作区根目录内操作，路径逃逸尝试会被拦截。

---

## RAG（代码库检索）

Nexus 自动为工作区构建语义索引，并在每次查询时注入相关代码块。

### 工作原理

1. **启动时**：扫描工作区，构建 BM25 关键词索引（大多数项目约 1 秒）
2. **后台**：若配置了嵌入模型，异步生成向量嵌入
3. **每次查询**：检索 Top-8 最相关代码块（有向量则用语义检索，否则 BM25 兜底），以 `# Relevant Code` 格式注入系统 prompt
4. **增量缓存**：持久化到 `~/.local/share/nexus-v1/index/<hash>/`，按文件 mtime 追踪，重启时只重新嵌入变更文件
5. **文件监视**：TUI 运行期间自动监听工作区变更，增量更新索引，无需重启

### RAG 状态（BottomBar）

| 徽标 | 含义 |
|------|------|
| `rag:bm25` | 仅关键词搜索（未配置嵌入模型，或嵌入失败） |
| `rag:240/1200` | 向量后台生成中 —— 进度计数器 |
| `rag:vec` | 完整语义搜索就绪 |

### 手动重建索引

```zsh
nexus index               # 从 CLI 重建（显示嵌入进度）
# 或在 TUI 内：
/index                    # TUI 运行时重建
```

### 配置嵌入模型

在 `~/.config/nexus-v1/runtime.json` 中添加 `embeddingModelId`：

```json
{
  "defaultRuntimeId": "lmstudio",
  "embeddingModelId": "text-embedding-nomic-embed-text-v1.5",
  "runtimes": [...]
}
```

默认使用 `text-embedding-nomic-embed-text-v1.5`（在 LM Studio 中加载即可）。任何 OpenAI 兼容的 `/v1/embeddings` 端点均可使用。

---

## 多模型路由

Nexus 可根据任务类型将不同查询路由到不同模型。在 `runtime.json` 中配置各 profile 的模型绑定：

```json
{
  "profiles": {
    "coder":        { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-coder-30b" },
    "planner":      { "runtimeId": "lmstudio", "modelId": "qwen/qwen3.6-35b-a3b" },
    "summarizer":   { "runtimeId": "lmstudio", "modelId": "qwen/qwen3.6-35b-a3b" },
    "fast-checker": { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-4b" }
  }
}
```

在 **chat 模式**下，每次查询通过关键词启发式方法自动分类：

| Profile | 触发条件 |
|---------|---------|
| `coder` | 代码块、文件路径、implement/fix/debug/refactor… |
| `planner` | plan/outline/roadmap/steps/strategy… |
| `summarizer` | summarize/explain/what is/describe… |
| `fast-checker` | 短查询（< 45 字符）、check/verify… |
| `fallback-general` | 未达到 ≥ 2 个信号的情况 |

`/plan` 和 `/agent` 模式下，用户的显式选择始终优先于自动分类。如果未配置对应 profile 绑定，自动回退到默认运行时。

---

## 技能（Skills）

技能是存储在 `skills/builtin/` 和 `~/.config/nexus-v1/skills/` 中的提示模板。通过 `/skill` 使用：

```
/skill engineer      # 工程师助手人格
/skill code-review   # 结构化代码审查
/skill debug         # 系统性调试
/skill refactor      # 带解释的重构
/skill adr           # 架构决策记录
```

---

## 子智能体委派

在 agent 模式下，模型可调用 `agent.delegate` 将子任务交给子智能体：

```
agent.delegate {"task": "为 src/utils.ts 编写单元测试"}
agent.delegate {"task": "分析 API 端点", "model": "qwen/qwen3.6-35b-a3b"}
agent.delegate {"task": "重构认证模块", "profile": "coder"}
```

运行时，**SubtaskStrip** 显示进度：
```
↳ 子智能体
│ ◌ 为 src/utils.ts 编写单元测试   ← 运行中
│ ✓ 分析 API 端点                  ← 完成
```

子智能体以 `policyMode: auto` 运行（无需审批提示），且不能再次委派。

---

## 运行时配置

配置加载顺序：

1. `$NEXUS_V1_RUNTIME_CONFIG`（环境变量路径）
2. `~/.config/nexus-v1/runtime.json`
3. `config/runtime.json`（本地项目覆盖）
4. 内置默认值（LM Studio，`http://localhost:1234/v1`）

`~/.config/nexus-v1/runtime.json` 示例：

```json
{
  "profile": "local-default",
  "defaultRuntimeId": "lmstudio",
  "embeddingModelId": "text-embedding-nomic-embed-text-v1.5",
  "runtimes": [
    {
      "id": "lmstudio",
      "kind": "lmstudio",
      "baseUrl": "http://localhost:1234/v1",
      "role": "primary",
      "apiKey": "lm-studio",
      "defaultModelId": "qwen/qwen3.6-35b-a3b"
    }
  ],
  "profiles": {
    "coder": { "runtimeId": "lmstudio", "modelId": "qwen/qwen3-coder-30b" }
  }
}
```

支持的运行时类型：`lmstudio` · `openai-compatible` · `ollama` · `mlx`

---

## API 桥接（IDE 集成）

Nexus 包含一个 HTTP 服务，用于 VS Code 等 IDE 集成。

```zsh
bun run serve          # 启动于 http://localhost:7860
NEXUS_API_PORT=8080 bun run serve   # 自定义端口
```

### 接口列表

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/v1/health` | 服务健康状态、版本、运行时列表 |
| GET | `/v1/models` | 所有运行时的可用模型 |
| GET | `/v1/nexus/probe` | 模型可达性探测 |
| POST | `/v1/nexus/chat` | 对话 —— SSE 流（OpenAI delta 格式） |
| POST | `/v1/nexus/agent` | 智能体 —— QueryEvents SSE 流 |
| POST | `/v1/nexus/plan` | 规划 —— QueryEvents SSE 流 |
| POST | `/v1/nexus/cancel` | 中止活跃任务 |
| POST | `/v1/nexus/approve` | 审批/拒绝待处理工具权限 |
| POST | `/v1/nexus/review/apply` | 应用所有待处理文件变更 |
| POST | `/v1/nexus/review/revert` | 还原所有待处理文件变更 |

所有响应包含 `Access-Control-Allow-Origin: *`，兼容 VS Code WebView。

---

## 项目结构

```
nexus/
├── apps/
│   ├── cli/                   # 终端 UI（React + Ink）
│   │   └── src/
│   │       ├── index.ts       # 启动引导、工具注册、RAG、渲染循环
│   │       ├── App.tsx        # 根组件
│   │       ├── version.ts     # APP_VERSION
│   │       └── ui/            # TopBar、BottomBar、Prompt、MessagesPane …
│   └── api/                   # HTTP 桥接服务（IDE 集成）
│       └── src/index.ts       # Bun HTTP 服务 —— REST + SSE
├── packages/
│   ├── types/                 # 品牌类型（TraceId、SessionId …）
│   ├── event-protocol/        # QueryEvent 联合类型与流协议
│   ├── query-engine/          # LLM 会话循环、工具分发、上下文压缩
│   ├── state-store/           # 不可变 AppState + 事件 reducer
│   ├── tool-runtime/          # ToolRegistry、ToolResult、defineTool()
│   ├── permission-pipeline/   # 权限作用域与决策
│   ├── review-model/          # Diff 审核、应用/还原
│   ├── rag-index/             # 原生 TS RAG：BM25 + LM Studio 嵌入
│   ├── services/              # 运行时配置、网关适配器、模型注册
│   ├── bootstrap-runtime/     # 内核组装、配置加载、doctor
│   ├── design-system/         # 主题 tokens 和字形符号
│   ├── model-routing/         # Profile → 模型 ID 路由 + 自动分类
│   ├── task-state/            # 任务生命周期 FSM
│   └── project-routing/       # 工作区标识辅助工具
├── config/                    # 运行时配置模板
├── docs/                      # 架构与设计文档（中文）
├── skills/                    # 内置技能模板
├── stubs/                     # 无类型依赖的类型存根
├── archive/                   # Python V0 原型（已归档）
├── package.json               # Bun 工作区根
├── tsconfig.json              # TypeScript 项目引用
└── CHANGELOG.md
```

---

## 打包与发布

Nexus 编译为单个独立本地二进制文件，目标机器无需安装 Bun、Node 或 npm。

```zsh
bun run bundle                          # → bin/nexus（~61 MB，macOS arm64）
bun run install-local                   # 安装到 ~/.local/bin/nexus
bun run reinstall                       # 全量清理重建 + 重新安装

# 发布分发
scp bin/nexus user@remote:~/.local/bin/nexus
tar -czf nexus-macos-arm64.tar.gz -C bin nexus
```

交叉编译：使用 `--target` 参数 —— 参见 [Bun bundler 文档](https://bun.sh/docs/bundler/executables)。
