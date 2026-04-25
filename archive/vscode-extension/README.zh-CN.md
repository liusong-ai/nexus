<div align="right">
  <a href="README.md">English</a> | <strong>中文</strong>
</div>

# Nexus VS Code 扩展

在 VS Code 中直接使用 Nexus，支持 `Chat`、`Agent` 和 `Plan` 三种工作流。

## 当前功能

- 活动栏侧边栏 Chat 视图
- 底部工具栏模式切换（`Chat` / `Agent` / `Plan`）
- 可配置 Nexus API 地址
- 从 `/v1/models` 刷新模型列表
- 通过 `/v1/index` 触发工作区索引
- 流式响应来自 `/v1/nexus/chat`、`/v1/nexus/agent`、`/v1/nexus/plan`
- `Agent` / `Plan` 请求会显式传递当前工作区的 `project` 与 `workspace_root`
- 自动注入当前编辑器上下文
- 选区感知提问
- 当前文件 diagnostics 随请求一起发送
- 命令：将当前选区发送到 Chat 输入框
- 模型选择器旁的紧凑 IDE 上下文指示器
- 一键将代码块写回活动编辑器
- unified diff / patch 应用到工作区文件
- 应用前的 Patch 预览弹窗
- 针对 `run_command`、写文件等敏感工具调用的审批卡片
- `Stop` 可向后端发送真实任务取消信号，用于 Agent / Plan
- 变更审阅支持回滚到任务开始时的 Git 快照，并处理任务中新建文件
- 每条回答附带耗时和工作区变更快照
- 可点击的变更文件行，直接在编辑器中打开
- 紧凑任务时间线，风格对齐 Nexus Web UI / Codex 流程

## 工作区与项目路由

- 扩展会将当前 VS Code 工作区目录名视为 Nexus 的主项目命名空间。
- `Chat` 模式会用这个项目名做 RAG 和记忆检索。
- `Agent` 与 `Plan` 会同时发送 `project` 和 `workspace_root`，确保索引搜索、文件工具、Git 工具都绑定到同一个仓库。
- Agent 类请求不再静默回退到旧的 `default` 索引。
- 如果索引请求传入了无效目录，后端会直接拒绝，而不是创建一个空的项目壳。

---

## 本地运行

1. 在 VS Code 中打开 `vscode-extension/` 文件夹。
2. 启动调试配置 `Run Nexus Extension`。
3. 在新窗口中，点击活动栏的 `Nexus` 图标。
4. 在本地启动 Nexus：

```bash
nexus ui
```

或：

```bash
nexus
```

将扩展 API URL 设置为本地 Nexus 实例地址，通常为：

```
http://127.0.0.1:7860
```

扩展现在会在启动时自动探测本地 `7860` 或 `8000` 上的 Nexus API，但仍建议优先填写实际运行端口。

---

## 安装方式

### 方式一：直接在扩展开发宿主中运行（推荐开发阶段）

这是开发过程中最快的方式。

1. 在 VS Code 中打开 [vscode-extension](../vscode-extension) 文件夹。
2. 打开"运行和调试"面板。
3. 选择 `Run Nexus Extension`。
4. 开始调试（F5）。
5. VS Code 会启动一个新的"扩展开发宿主"窗口。
6. 在新窗口中，点击活动栏的 `Nexus` 图标。
7. 在终端中启动本地 Nexus：

```bash
nexus ui
```

或：

```bash
nexus
```

8. 在扩展面板中，将 `API URL` 设置为本地 Nexus 服务地址。如果端口发生了回退，请使用实际运行的端口：

```
http://127.0.0.1:7860
```

9. 选择 `Chat`、`Agent` 或 `Plan`，开始使用。

---

### 方式二：打包为 `.vsix` 并安装到正式 VS Code

这是更接近发布的工作流程。

1. 在终端中进入 [vscode-extension](../vscode-extension) 目录。
2. 安装打包工具（仅需一次）：

```bash
npm install
```

3. 构建 VSIX 包：

```bash
npm run package
```

4. 打包完成后，`vscode-extension/` 目录下会生成一个 `.vsix` 文件。
5. 打开 VS Code。
6. 打开扩展视图。
7. 点击右上角的 `...` 菜单。
8. 选择 `从 VSIX 安装...`。
9. 选择生成的 `.vsix` 文件。
10. 按提示重新加载 VS Code。

---

### 安装后的使用步骤

1. 在 VS Code 中打开你的项目。
2. 打开 `Nexus` 侧边栏。
3. 确保本地 Nexus 正在运行（`nexus` 或 `nexus ui`）。
4. 将扩展 `API URL` 设置为本地服务地址。
5. 刷新模型列表，开始对话。

---

### 更新扩展

如果使用开发宿主方式：

1. 停止当前 F5 会话。
2. 重新运行 F5。

如果使用 VSIX 包方式：

1. 用 `npm run package` 重新构建包。
2. 再次通过"从 VSIX 安装..."安装新包。
3. 重新加载 VS Code。

---

### 卸载扩展

如果是通过 VSIX 安装的：

1. 打开 VS Code 扩展视图。
2. 找到 `Nexus`。
3. 点击"卸载"。
4. 重新加载 VS Code。

---

## 选区工作流

- 在编辑器中选择代码。
- 从命令面板运行 `Nexus: Send Selection To Chat`。
- 选中的代码会插入到输入框，同时扩展将当前编辑器上下文一并发送给 Nexus。

---

## 将代码写回编辑器

- 扩展只将可执行的代码围栏块提升为编辑器操作；小段示例代码保持为普通消息内容。
- **替换选区** — 用返回的代码替换当前编辑器选区。
- **在光标处插入** — 在当前光标位置插入返回的代码。
- 如果 Nexus 返回 `diff` 或 `patch` 围栏块，`应用补丁` 会将变更写入工作区文件。
- **预览补丁** — 先打开一个 dry-run 摘要，可在应用前查看哪些文件和代码段会被修改。
- 在补丁预览中，`打开 Diff` 可以在应用前以并排方式查看该文件的变更。
- 预览弹窗提供 `应用补丁` 和 `取消` 两个操作。

## 审批、取消与回滚

- 在 `Agent` 模式下，`run_command`、`write_file`、`str_replace` 这类敏感工具调用会触发内联审批卡片。
- 点击 `Allow` 会从当前暂停的工具步骤继续执行；点击 `Deny` 会安全拒绝本次工具调用并结束该轮运行。
- `Stop` 对 `Agent` / `Plan` 已具备任务级取消能力，不再只是停止本地流式显示。
- `Review changes` 会保留本次任务作用范围内的文件变更。
- 现在消息级别的代码审阅已经统一：文件改动、patch、snippet 和工作区摘要会收敛到同一套 `Review changes` 入口。
- `Reject` / `Reject all` 会把文件恢复到任务开始时记录的 Git 状态。
- 对于任务中新建的文件，回滚时会直接删除，而不是错误地尝试从 `HEAD` 恢复。

---

## UI 说明

- 侧边栏以对话为核心：设置通过右上角图标访问，不占用主界面。
- 模型、模式和发送控件集成在输入框工具栏中。
- 思考过程和任务步骤以更紧凑的队列样式渲染，与 Nexus Web UI 和编程 agent 工作流风格一致。
- 每条回答的工作区变更卡片附在该回答下方，而非作为永久侧边栏模块渲染。
- 项目路由和来源诊断信息现在默认隐藏，可在设置中打开 `debug overlay` 查看，不再长期占用顶部空间。
- 后端 `task_state` 与工具来源标记会直接驱动状态文案，让“当前在做什么”和“结果来自哪里”更清楚。

---

## 模式说明

- **Chat 模式** — 使用 RAG 和记忆开关，适合问答和代码检索。
- **Agent 模式** — 使用 Nexus 工具执行端点，自主调用工具完成任务；RAG 和记忆开关在此模式下禁用。
- **Plan 模式** — LLM 先生成分步计划，再逐步执行每个步骤；RAG 和记忆开关在此模式下禁用。

扩展目前将编辑器上下文作为 system message 发送，使 Nexus 能基于当前文件给出更精准的回答。

输入框上方的上下文标签（文件、选区、diagnostics）可点击移除，控制每次请求携带的上下文范围。

---

## 打包说明

扩展包含一个最简的 `.vscodeignore` 文件。

本地打包命令：

```bash
npm run package
```
