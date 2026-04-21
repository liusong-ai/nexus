# Nexus 验收矩阵

本文档定义 Nexus 在 CLI、Web UI、VS Code 扩展、API、MCP 等表面的基础验收清单。

在合并里程碑级改动或准备 release candidate 前，应至少跑完一次。

---

## 使用方式

- 请基于真实本地项目执行，不要只在 Nexus 自仓库内验证。
- 每条记录 `pass / fail / blocked`。
- 发现失败项时，先记录问题，再继续后续验证。

建议记录字段：

| 字段 | 含义 |
|---|---|
| `status` | pass / fail / blocked |
| `surface` | cli / web / vscode / api / mcp |
| `workspace` | 测试项目名 |
| `model` | 本次测试使用的模型 |
| `notes` | 简短备注或失败说明 |

---

## 测试工作区准备

至少准备以下几类工作区：

1. 正常单仓库项目（包含 README 与 CHANGELOG）
2. 尚未索引的项目
3. 索引已过期的项目
4. VS Code 多根工作区
5. 嵌套 git repo 场景

---

## A. 项目绑定与路由

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| A-1 | VS Code | 打开工作区 A，提问“当前项目结构” | 回答必须绑定到工作区 A |
| A-2 | VS Code | 切模型并新建 session 后再问一次 | 项目身份不漂移 |
| A-3 | Web UI | 选择同一项目并提问结构 / 最近更新 | 回答与同一工作区一致 |
| A-4 | API | 调 `/v1/nexus/agent` 并传 `project + workspace_root` | 文件工具与代码搜索绑定同一项目 |
| A-5 | CLI | 在工作区内直接运行 `nexus` | 默认项目名等于当前目录名 |
| A-6 | VS Code | 多根工作区中，活动编辑器位于文件夹 B | 助手绑定到 B，而不是 A |
| A-7 | VS Code / Web UI | 用非法 root 建索引 | 后端拒绝请求，且不会生成空项目壳 |

---

## B. 索引健康状态

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| B-1 | Web UI | 查看未索引项目 | 显示 `未索引` 或等价提示 |
| B-2 | VS Code | 打开空索引项目 | 顶部工作区徽标显示空 / 缺失索引状态 |
| B-3 | API | 调 `/v1/projects/health` | 返回 indexed / stale / empty 及计数 |
| B-4 | Web UI | 对合法项目重新索引 | 文件数和向量节点数变为非零 |
| B-5 | VS Code | 索引后修改源码文件 | 过期状态可见，或给出刷新建议 |

---

## C. Agent 与 Plan 生命周期

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| C-1 | VS Code | 对仓库级问题运行 Agent | 任务状态经历 preparing / working / completed |
| C-2 | Web UI | 在 Plan 模式执行多步任务 | 计划队列、活动步骤、完成状态稳定显示 |
| C-3 | API | 直接消费 agent SSE 流 | `task_state`、`tool_call`、`tool_result`、`done` 事件结构稳定 |
| C-4 | VS Code | 长任务执行中点击 Stop | 后端任务真正被取消 |
| C-5 | VS Code | 审批等待时点击 Stop | 任务干净退出，UI 不残留卡死状态 |

---

## D. 审批、编辑与回滚

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| D-1 | VS Code | Agent 在默认权限下触发 `run_command` | 出现审批卡片 |
| D-2 | VS Code | 点击 `Deny` | 工具调用被安全拒绝，本轮运行停止 |
| D-3 | VS Code | 点击 `Allow` | 任务从暂停点继续执行 |
| D-4 | VS Code | Agent 修改已有文件 | `Review changes` 中出现 diff |
| D-5 | VS Code | Agent 新建文件后执行 `Reject all` | 新文件被删除 |
| D-6 | VS Code | 修改已有文件后执行 `Reject all` | 文件恢复到任务开始时的 Git 快照 |
| D-7 | Web UI | 助手产生文件改动 | Web UI 使用相同的 `Review changes` 语义 |

---

## E. 编辑器原生入口

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| E-1 | VS Code | 右键选区 → `Ask with Nexus` | 打开侧栏并填入 prompt |
| E-2 | VS Code | 右键选区 → `Explain / Refactor / Fix` | 输入框注入对应意图文案 |
| E-3 | VS Code | Problems 面板 quick fix → `Fix with Nexus` | 诊断范围与消息被正确注入 |
| E-4 | VS Code | Problems 面板 quick fix → `Explain with Nexus` | 解释 prompt 正确绑定该诊断 |

---

## F. Chat 与基础稳定性

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| F-1 | Web UI | 普通聊天请求 | 正常流式返回 |
| F-2 | VS Code | 普通聊天请求 | 正常流式返回 |
| F-3 | VS Code | 重新打开面板后恢复 session | 历史会话完整保留 |
| F-4 | Web UI | 新建 session | 当前会话先保存，再干净开始新会话 |

---

## G. 安全与护栏

| ID | 表面 | 检查项 | 预期结果 |
|---|---|---|---|
| G-1 | API | 尝试访问工作区外文件 | 被路径沙箱拒绝 |
| G-2 | Agent | 使用 `fetch_url` 访问内网 / 本地地址 | 请求被拦截 |
| G-3 | Agent | 打开误导性编辑器文件后问仓库级问题 | 已验证仓库事实优先，不被编辑器绑架 |
| G-4 | Agent | 工具输出与文档描述混合 | 最终回答不伪造未验证目录树 |

---

## H. 发布门槛

满足以下条件后，才应合并或发布：

- `A`、`C`、`D` 三类检查全部通过
- 当前所有 `P0` 回归项无失败
- 至少完整跑通一次：
  - VS Code 扩展
  - Web UI
  - 直接 API / SSE

若以下任一项失败，应阻塞发布：

- 项目路由错误
- 空 / 过期索引没有明确暴露
- Stop 只停客户端，不停后端任务
- Review / Rollback 导致文件损坏
