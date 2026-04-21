<div align="right">
  <a href="README.md">English</a> | <strong>中文</strong>
</div>

# Nexus

**本地 AI 基础设施平台** — RAG · MCP · Agent 集成 · 多后端

Nexus 是一个完全本地化、后端无关的 AI 基础设施层。它提供语义检索（RAG）、Model Context Protocol（MCP）服务端和 REST API，专为 AI 编程助手设计，所有数据永远不离开本机。

---

## 架构概览

```
┌──────────────────────────────────────────────────────────┐
│            AI Agents & Coding Assistants                 │
│  Claude Code  │  Continue  │  Cursor  │  Cline  │  Roo  │
└───────────────────────┬──────────────────────────────────┘
                        │  MCP (stdio/HTTP) · REST API
┌───────────────────────▼──────────────────────────────────┐
│                     NEXUS                                │
│  RAG Engine · MCP Server · Code Parser · Hybrid Search  │
└───────────────────────┬──────────────────────────────────┘
                        │  OpenAI-compatible API
┌───────────────────────▼──────────────────────────────────┐
│                Local LLM Backend                         │
│      LM Studio  │  mlx-lm (Apple Silicon)  │  Ollama     │
└──────────────────────────────────────────────────────────┘
```

---

## 核心能力

| 能力 | 说明 |
|------|------|
| **混合检索** | 向量 + BM25 双路并行，RRF 融合，可选交叉编码器重排 |
| **代码感知索引** | tree-sitter AST 解析，符号级精度，支持 13 种语言 |
| **MCP 服务端** | stdio 和 HTTP 双传输，20+ 工具覆盖搜索、符号、上下文、Git、终端、Web、SQL |
| **REST API** | OpenAI 兼容补全 + 流式 SSE，Agent/Plan 端点，Skills，Memory |
| **Web UI** | 浏览器管理面板 — 对话、项目、记忆、技能 |
| **Agent & Plan 模式** | 自主工具调用循环 和 多步骤计划执行 |
| **Skills 系统** | 文件驱动的技能库（工程、架构、产品、QA），支持自定义 |
| **持久记忆** | 语义记忆召回，自动注入每次对话 |
| **终端对话** | Rich 交互式 REPL（默认直接 `nexus`），支持 chat/agent/plan 三种模式 |
| **VS Code 扩展** | IDE 内置 Nexus 侧边栏，支持 Chat / Agent / Plan、会话历史、Markdown 渲染、工具调用卡片、文件/图片附件、工作区感知上下文注入、编辑器右键代码动作（Ask / Explain / Refactor / Fix）、诊断快速修复集成、索引健康状态展示 |
| **多后端** | LM Studio · mlx-lm · Ollama，配置一行切换 |
| **多项目** | 每个项目独立索引命名空间 |
| **增量索引** | SHA-256 hash manifest，只重新索引有变更的文件 |
| **完全离线** | 无云调用、无遥测，数据不出本机 |

---

## 支持的 Agent

| Agent | 协议 | 状态 |
|-------|------|------|
| **Claude Code** | MCP stdio | ✅ 支持 |
| **Cursor** | MCP stdio | ✅ 支持 |
| **Cline** | MCP stdio | ✅ 支持 |
| **Roo Code** | MCP stdio | ✅ 支持 |
| **Continue** | MCP + HTTP Context Provider | ✅ 支持 |
| **自定义 Agent** | REST API | ✅ 支持 |

---

## 支持的本地后端

| 后端 | Embedding | LLM | 推荐场景 |
|------|-----------|-----|---------|
| **LM Studio** | ✅ | ✅ | 通用，GUI 管理模型，Windows/Mac/Linux |
| **mlx-lm** | ✅（需配合 LM Studio） | ✅ | Apple Silicon，速度最快 |
| **Ollama** | ✅ | ✅ | 最简单安装，跨平台 |

---

## 快速开始

### 第一步：启动本地 LLM 运行时

#### 推荐方案：oMLX + LM Studio（Apple Silicon）

**oMLX**（代码 LLM，端口 8080）

1. 从 App Store 或 [GitHub](https://github.com/ml-explore/mlx-examples) 下载 oMLX
2. 加载 `Qwen2.5-Coder-7B-4bit`（约 4 GB）或任意 mlx-community 模型
3. 启动服务器 — 运行在 `http://localhost:8080`

**LM Studio**（Embedding 模型，端口 1234）

1. 下载 [LM Studio](https://lmstudio.ai)
2. 搜索并下载 `nomic-embed-text-v1.5`（274 MB）
3. Local Server → Start（端口 1234）

#### 备选方案 A — 仅 LM Studio（Windows / Linux / Mac）

使用单个 LM Studio 实例同时承担 Embedding 和 LLM — 两个模型可同时加载（LM Studio 0.3 起支持）。

#### 备选方案 B — Ollama（最简安装）

```bash
brew install ollama
ollama serve &
ollama pull nomic-embed-text
ollama pull qwen2.5-coder:7b
```

### 第二步：安装 Nexus

```bash
git clone https://github.com/yourname/nexus
cd nexus
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[all]"
```

### 第三步：配置

```bash
cp config/nexus.example.yaml config/nexus.yaml
```

按后端填写 `config/nexus.yaml`（见下方[完整配置示例](#完整配置示例)）。

### 第四步：索引项目

```bash
nexus index /path/to/your/project
```

### 第五步：连接 Agent

```bash
# Claude Code / Cursor / Cline / Roo — 生成 MCP 配置文件
nexus init /path/to/your/project

# Continue — 启动 REST API
nexus serve

# Nexus 终端对话 — 同时自动拉起 REST API 和 MCP 伴随服务
nexus
```

### 第六步：查询测试

```bash
nexus query "how does authentication work?"

# 或交互式 REPL
nexus query
```

---

## 完整配置示例

### LM Studio

```yaml
backend:
  type: lmstudio
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"
  llm_model: "qwen2.5-coder-7b-instruct"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
  request_timeout: 120
  max_retries: 3
```

### oMLX + LM Studio Embedding（Apple Silicon 推荐）

```yaml
backend:
  type: mlx
  base_url: "http://localhost:8080/v1"        # oMLX
  api_key: "mlx"
  llm_model: "mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"
  embed_base_url: "http://localhost:1234/v1"  # LM Studio
  embed_api_key: "lm-studio"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
```

### Ollama

```yaml
backend:
  type: ollama
  base_url: "http://localhost:11434"
  api_key: ""
  llm_model: "qwen2.5-coder:7b"
  embed_model: "nomic-embed-text"
  embed_dim: 768
  embed_batch_size: 1    # Ollama 不支持 batch，必须为 1
```

### 存储与检索

```yaml
storage:
  type: chroma           # chroma（推荐）| simple（无依赖，小项目）
  path: "~/.nexus/indexes"

index:
  skip_dirs: [node_modules, .git, .venv, __pycache__, dist, build]
  min_symbol_lines: 3
  max_symbol_tokens: 1024
  include_file_summary: true

query:
  top_k: 5
  dense_top_k: 20
  sparse_top_k: 20
  use_reranker: false    # 开启后精度更高但有延迟，需安装 nexus[reranker]

mcp:
  transport: stdio       # stdio | http
  http_port: 3000

api:
  host: "127.0.0.1"
  port: 8000
```

---

## CLI 命令

```bash
nexus index   <root>            # 构建/更新索引（增量，自动跳过未变更文件）
nexus index   <root> --rebuild  # 强制全量重建

nexus query   [query]           # 单次查询或交互式 REPL
nexus query   -k 10             # 返回 10 条结果

nexus serve                     # 启动 REST API + Web UI（http://localhost:8000）
nexus ui                        # 直接启动 Web UI（http://localhost:7860/ui）
nexus mcp                       # 启动 MCP 服务端（stdio）
nexus mcp     --transport http --port 3000

nexus                           # 默认进入终端对话
nexus --mode agent              # 直接以 Agent 模式启动
nexus --mode plan               # 直接以 Plan 模式启动
nexus chat                      # 终端交互对话（对话模式）
nexus chat    --mode agent      # Agent 模式 — 自主工具调用循环
nexus chat    --mode plan       # Plan 模式 — 生成计划后逐步执行
nexus chat    --project myproj  # 指定活跃项目

nexus launch   claude           # 通过本地 Nexus 代理启动 Claude
nexus launch   codex            # 通过本地 Nexus 代理启动 Codex

nexus status                    # 查看索引统计
nexus init    <root>            # 生成 Agent 配置文件（.claude/ .continue/ .cursor/）

nexus skills list               # 查看内置和用户自定义 skills
nexus skills run engineering/code-review --args "review this module"
nexus skills sync <root>        # 导出 skills 为 Claude slash commands
```

说明：
- `nexus` 和 `nexus ui` 现在会在需要时自动拉起 REST API / MCP 伴随服务。
- 如果默认 API 或 MCP 端口被占用，Nexus 会自动回退到下一个可用端口。
- `nexus chat` 仍然可用，但推荐直接使用 `nexus` 作为默认入口。

## VS Code 扩展

项目现在包含一个本地 VS Code 扩展骨架，目录在 [vscode-extension](</Users/aistation/AI/workspace/nexus/vscode-extension>)，用于在 IDE 内直接使用 Nexus。

- VS Code 侧边栏内置 `Chat`、`Agent`、`Plan` 三种模式
- 自动注入当前文件、选区与 diagnostics 上下文
- 流式任务时间线，风格对齐 Nexus Web UI 的 Agent / Plan 任务流
- 支持 patch 预览、侧边 diff、以及回写编辑器
- 每条回答可附带工作区改动文件快照
- Agent / Plan 显式绑定当前工作区项目，避免误用旧的 `default` 索引

开发调试：

```bash
cd vscode-extension
npm install
```

然后在 VS Code 中打开 `vscode-extension/`，运行 `Run Nexus Extension` 调试配置即可。

安装与打包说明见 [vscode-extension/README.md](</Users/aistation/AI/workspace/nexus/vscode-extension/README.md>)。

索引与项目路由说明：

- 如果未手动指定项目名，Nexus 现在会默认使用当前工作区目录名作为项目命名空间。
- `Agent` / `Plan` 请求会同时传递当前 `project` 和 `workspace_root`，确保文件工具与语义检索始终绑定到同一个项目。
- 项目列表不再默认注入空的 `default` 命名空间；无效索引目录会直接报错，而不是生成 `0 文件 / 0 向量节点` 的空壳项目。

---

## MCP 工具列表

| 分类 | 工具 | 说明 |
|------|------|------|
| 搜索 | `search` | 混合向量 + BM25 检索 |
| 搜索 | `search_code` | 按语言/种类过滤的代码搜索 |
| 符号 | `lookup_symbol` | 按名字精确/模糊查找符号 |
| 符号 | `get_file_outline` | 返回文件中所有符号大纲 |
| 符号 | `find_references` | 查找符号的使用位置 |
| 上下文 | `get_context` | 返回格式化的 prompt 上下文块 |
| 上下文 | `get_related_context` | 返回与指定文件相关的上下文 |
| 管理 | `index_status` | 索引统计 |
| 管理 | `trigger_reindex` | 触发索引构建 |
| 管理 | `health_check` | 后端健康检查 |
| 管理 | `list_projects` | 列出所有项目命名空间 |
| Git | `git_status` | 工作区状态 |
| Git | `git_log` | 提交历史 |
| Git | `git_diff` | 文件或暂存区差异 |
| Git | `git_blame` | 逐行作者信息 |
| Git | `git_branches` | 列出所有分支 |
| Git | `git_show` | 查看指定提交内容 |
| 终端 | `run_command` | 执行 Shell 命令（安全模式白名单） |
| 终端 | `list_directory` | 列出目录文件 |
| Web | `web_search` | DuckDuckGo 搜索（无需 API Key） |
| Web | `fetch_url` | 获取并提取网页正文 |
| Web | `search_docs` | 站点限定的文档搜索 |
| SQL | `sql_query` | 执行 SQL（SQLite / PostgreSQL / MySQL） |
| SQL | `sql_schema` | 查看数据库结构 |

---

## REST API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/v1/health` | 后端健康检查 |
| GET | `/v1/models` | 列出可用模型（代理自后端） |
| GET | `/v1/projects` | 列出所有项目 |
| DELETE | `/v1/projects/{name}` | 删除项目 |
| GET | `/v1/status/{project}` | 索引统计（含最后更新时间） |
| POST | `/v1/search` | 混合检索 |
| POST | `/v1/context` | 格式化上下文（prompt 注入） |
| POST | `/v1/index` | 触发索引构建 |
| POST | `/v1/chat/completions` | OpenAI 兼容补全（流式 SSE） |
| POST | `/v1/nexus/chat` | RAG + 记忆增强对话（流式 SSE） |
| POST | `/v1/nexus/agent` | Agent 模式 — 自主工具调用（流式 SSE） |
| POST | `/v1/nexus/plan` | Plan 模式 — 计划生成 + 执行（流式 SSE） |
| GET | `/v1/skills` | 列出所有技能 |
| POST | `/v1/skills/{category}/{name}/run` | 运行技能 |
| GET | `/v1/memory` | 查询/搜索记忆 |
| POST | `/v1/memory` | 新增记忆 |
| DELETE | `/v1/memory/{id}` | 删除记忆 |

Swagger UI 文档：`http://localhost:8000/docs`

---

## 支持的编程语言

tree-sitter AST 解析，提取函数、方法、类、结构体等符号：

`Python` · `TypeScript` · `TSX` · `JavaScript` · `JSX` · `Go` · `Rust` · `Java` · `C` · `C++` · `C#` · `Ruby` · `Bash`

---

## 故障排查

| 现象 | 解决 |
|------|------|
| `Backend healthy: False` | 确认 LM Studio / mlx-lm / Ollama 已启动 |
| `embed_dim` 不匹配 | 确认 `embed_dim` 与模型实际输出维度一致（nomic=768，bge-m3=1024） |
| 索引后 `nodes_added: 0` | 检查 `min_symbol_lines`（默认 3），或文件扩展名是否在 `include_extensions` |
| MCP 工具不出现在 Claude Code | 确认 `.claude/mcp.json` 路径正确，`python` 指向 venv |
| ChromaDB 报错 | `pip install 'nexus-ai[chroma]'` 或改用 `storage.type: simple` |
| Ollama 索引极慢 | `embed_batch_size` 必须设为 `1`（Ollama 限制） |

---

## 项目结构

```
nexus/
├── nexus/
│   ├── core/
│   │   ├── config.py          # NexusConfig 配置树和 YAML 加载器
│   │   ├── backends/          # LLM + embedding 后端抽象（LMStudio/MLX/Ollama）
│   │   └── storage/           # 向量存储抽象（Chroma/Simple）
│   ├── rag/
│   │   ├── indexer.py         # 索引编排（文件发现、hash 增量、批量 embed）
│   │   ├── retriever.py       # HybridRetriever（向量 + BM25 + RRF）
│   │   ├── bm25.py            # BM25Index（rank-bm25，pkl 持久化）
│   │   ├── reranker.py        # 可选交叉编码器重排
│   │   ├── watcher.py         # FileWatcher（watchdog + 防抖）
│   │   └── code/              # tree-sitter 代码解析 pipeline
│   ├── mcp/
│   │   ├── server.py          # FastMCP 服务端入口
│   │   └── tools/             # search / symbols / context / git / terminal / web / sql
│   ├── api/
│   │   ├── server.py          # FastAPI REST 服务端
│   │   ├── agent.py           # Agent & Plan 流式循环，12 个内置工具
│   │   └── anthropic_proxy.py # Anthropic Messages API 代理
│   ├── ui/
│   │   └── web.py             # 浏览器管理界面（对话、项目、记忆、技能）
│   ├── skills/
│   │   ├── registry.py        # 文件驱动的技能注册表
│   │   ├── runner.py          # 技能执行引擎
│   │   └── builtin/           # 内置技能库（工程/架构/产品/QA）
│   ├── memory/
│   │   └── manager.py         # 持久记忆存储，支持语义召回
│   ├── terminal/
│   │   └── chat.py            # Rich 交互式终端对话
│   ├── agents/
│   │   └── generator.py       # .claude/ .continue/ .cursor/ 配置生成
│   ├── runtime.py             # NexusRuntime 单例
│   └── cli.py                 # Click CLI 入口
├── tests/unit/                # 单元测试，无需外部服务
├── config/
│   └── nexus.example.yaml
└── docs/
    ├── getting-started.md
    ├── backends.md
    ├── rag.md
    ├── mcp.md
    ├── api.md
    ├── agents.md
    ├── acceptance-matrix.md
    ├── acceptance-matrix.zh-CN.md
    ├── product-plan.md
    └── product-plan.zh-CN.md
```

---

## 开发

```bash
# 安装开发依赖
pip install -e ".[dev]"

# 运行单元测试（无需后端）
pytest tests/unit/ -v

# 类型检查
mypy nexus/

# 代码格式化
ruff check nexus/ tests/
```

---

## 文档

- [Getting Started](docs/getting-started.md) — 完整安装和配置向导
- [Backend Configuration](docs/backends.md) — 后端切换和模型推荐
- [RAG Engine](docs/rag.md) — 检索调优、重排配置
- [MCP Server](docs/mcp.md) — 所有工具的参数和返回格式
- [REST API Reference](docs/api.md) — 端点参考和示例
- [Agent Integration](docs/agents.md) — 各 Agent 接入详细步骤
- [Acceptance Matrix](docs/acceptance-matrix.md) — 发布前统一英文验收矩阵
- [验收矩阵](docs/acceptance-matrix.zh-CN.md) — 发布前统一中文验收清单
- [Productization Plan](docs/product-plan.md) — 产品化优化路线图（英文）
- [产品化优化计划](docs/product-plan.zh-CN.md) — 本地长期维护的产品计划表
- [Architecture](ARCHITECTURE.md) — 系统架构和设计决策

---

## 版本

**v0.5.0** — VS Code 扩展会话历史 · 工作区感知项目绑定 · 更安全的索引/项目路由

详见 [CHANGELOG](CHANGELOG.md)。

---

## 开源协议

Nexus 基于 [MIT License](LICENSE) 开源。

---

<div align="center">
  <a href="README.md">English</a> | <strong>中文</strong>
</div>
