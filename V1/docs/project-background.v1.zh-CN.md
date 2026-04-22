# V1 项目背景与环境约束

---

## 1. 文档目标

本文件用于记录 V1 项目的背景、现有 Nexus 系统能力、当前开发环境、运行时约束与模型基线。

它的作用不是替代产品计划，而是为 V1 的架构和范围控制提供现实依据，尤其回答：

- 为什么 V1 不能机械照搬 Claude Code 的规模
- 当前机器和运行时能稳定承载什么
- 当前 Nexus 已经有哪些可参考能力
- V1 在首阶段应该优先哪些目标，避免不切实际的功能膨胀

---

## 2. 项目背景

### 2.1 当前 Nexus 的定位

当前 Nexus 是本地 AI 编程代理平台的第一代实现，已经覆盖了较多核心能力：

- 本地 / OpenAI-compatible LLM 接入
- RAG 与项目索引
- MCP 与 REST API
- Web UI
- VS Code 扩展
- Agent / Plan 模式
- 审批、取消、回滚
- 项目绑定与工作区路由
- `Review changes` 与基础 diff-first 流程

### 2.2 当前仓库在 V1 中的角色

当前 Nexus 仓库在 V1 中不是最终代码骨架，而是：

- 参考实现
- 行为样本库
- 失败案例库
- 迁移验证源

也就是说，V1 不是对当前项目继续打补丁，而是：

- 吸收已经验证正确的行为语义
- 抛弃 V0/V0.5 阶段形成的结构耦合
- 用新的架构、语言和 UI 宿主重建系统

### 2.3 为什么要做 V1

主要原因不是“现有项目不能用”，而是：

- 现有结构更像逐步长出来的系统
- Python 对统一 CLI / IDE / UI 事件模型与类型治理不够理想
- Web UI / VS Code 扩展虽然已收敛，但核心状态和渲染边界仍偏松
- 产品化阶段需要更稳定的状态机、协议、审阅流与权限系统

---

## 3. V1 的目标边界

### 3.1 V1 要解决的问题

V1 主要要解决的是：

- 统一核心引擎
- 统一状态机
- 统一事件协议
- 统一审阅与回滚语义
- 统一 CLI / IDE / Web 的交互语言
- 支持多个本地大模型驱动的多 Agent 协同，而不是把所有任务都压在单一模型上

### 3.2 V1 不是要做什么

V1 首阶段不是为了在功能数量上超过 Claude Code，而是为了：

- 搭出一个可持续演进的平台架构
- 让后续功能不会再次长成一堆大聚合文件
- 让真实本地运行环境可以长期稳定承载

---

## 4. 当前工作环境

### 4.1 操作系统

当前开发与运行环境：

- 操作系统：macOS 26.4.1
- 内核：Darwin 25.4.0
- 架构：arm64

### 4.2 硬件概况

当前设备信息：

- 设备：Mac Studio
- 芯片：Apple M4 Max
- CPU：16 核（12 Performance + 4 Efficiency）
- 内存：128 GB

### 4.3 环境解读

这是一台较强的本地开发机器，但它仍然与 Claude Code 背后的云侧或企业级组合环境不同。

意味着：

- 可以稳定运行中大规模本地模型
- 可以同时跑 IDE、Web UI、向量索引、LM Runtime
- 但仍不适合无约束堆叠：
  - 超多常驻子 Agent
  - 过重的长上下文并发
  - 过多后台服务常驻
  - 无上限的本地 embedding / indexing / multi-process orchestration

换句话说：

- **V1 必须是“本地可承载的产品架构”**
- 而不是“模仿云端架构规模的本地复制品”

---

## 5. 当前 LLM / Embedding 运行时

### 5.1 当前主运行时

根据当前 Nexus 配置，主要运行时为：

- LLM Backend：LM Studio
- OpenAI-compatible Base URL：`http://localhost:1234/v1`
- API 语义：OpenAI-compatible local endpoint

### 5.2 当前默认模型配置

当前本地配置中的默认模型：

- 主 LLM：`qwen/qwen3.6-35b-a3b`
- Embedding：`text-embedding-nomic-embed-text-v1.5`
- Embedding 维度：`768`

### 5.3 当前示例 / 可用模型基线

从当前项目配置与实际工作流中，可确认的典型模型基线包括：

- `qwen/qwen3.6-35b-a3b`
- `openai/gpt-oss-20b`
- `qwen/qwen3-coder-next`
- `text-embedding-nomic-embed-text-v1.5`

说明：

- 这些模型并不代表 V1 必须绑定某一具体模型
- 但它们代表了 V1 首阶段必须考虑的真实本地运行范围

### 5.4 对架构的影响

这些现实条件决定了：

- V1 必须支持模型能力检测与差异化降级
- 不能假设所有模型都支持同一套 tool calling 能力
- 不能把 QueryEngine 设计成只适配某个云厂商的强能力接口
- 必须保留本地 OpenAI-compatible runtime 的优先适配地位

---

## 6. 当前 Nexus 系统配置基线

### 6.1 API / 服务端口

当前 Nexus 典型本地端口语义：

- REST API：默认配置 `8000`
- Web UI 内嵌运行时常见端口：`7860`
- MCP：典型端口 `3000`

这意味着 V1 需要明确区分：

- 实际运行端口
- 配置默认端口
- surface 内嵌服务与独立服务

### 6.2 索引与存储基线

当前默认索引配置：

- 存储：`chroma`
- 索引目录：`~/.nexus/indexes`
- 文档 chunk size：`512`
- overlap：`64`

V1 需要保留这些经验，但不应把这些实现细节直接固化到核心架构里。

### 6.3 当前工具策略基线

当前本地配置里可见：

- `terminal_allow_all: false`

这说明现有系统已经倾向：

- 默认保守
- 工具执行不自动放开

V1 权限模型应延续这一方向，而不是因为重写而退回默认宽松。

---

## 7. 现实约束：为什么不能直接照搬 Claude Code 的规模

### 7.1 Claude Code 可借鉴的，是架构分层，不是实现规模

Claude Code 值得借鉴的是：

- CLI Entry / Bootstrap / Services / State 分层
- QueryEngine 中心化
- Tool Registry 明确
- 权限与沙箱分层
- 终端 UI 架构清晰
- 多智能体编排留出正式边界

不应照搬的是：

- 假设随时有高性能云模型支撑
- 假设可以承载大量并发 agent 和服务
- 假设所有 provider 都有统一稳定能力
- 假设大规模状态树和 UI 复杂度可以“先做再优化”

### 7.2 对 V1 的实际要求

V1 首阶段应坚持：

- 单引擎优先
- 单任务流优先
- 单一 `Review changes` 语义优先
- 明确权限模型优先
- 清晰状态机优先

而不是优先做：

- 全量多 Agent
- 复杂队列系统
- 重型后台控制面
- 大而全插件市场

### 7.3 本地模型友好原则

V1 设计时必须显式考虑：

- 本地模型能力不一致
- 上下文预算有限
- 流式稳定性可能弱于云模型
- Tool calling 可能需要 text-mode fallback
- 多轮任务必须允许中途压缩、降级和恢复

---

## 8. V1 架构决策的现实依据

基于当前环境，V1 选择：

- **TypeScript-first**
- **React + Ink**
- **本地优先、Provider 可替换**
- **统一事件协议**
- **统一状态机**
- **统一审阅模型**

其原因不是“技术潮流”，而是现实需要：

- TypeScript 更适合统一 CLI / IDE / React / Bridge 类型系统
- React + Ink 更适合终端 UI 的组件化、键盘模型与可测试性
- 本地优先更符合当前使用场景和硬件投入
- 统一协议能减少跨 surface 行为漂移

---

## 9. V1 首阶段范围建议

### 9.1 首阶段应该优先做

1. Bootstrap / Runtime 装配
2. QueryEngine 最小闭环
3. Tool Registry + Tool Runtime
4. Permission Engine + Sandbox 模型
5. State Store
6. Terminal UI MVP（React + Ink）
7. Review changes 统一模型
8. 多 Agent 基础编排骨架，至少支持：
   - 主 Agent
   - SubAgent / Worker
   - 多本地模型路由
   - 子任务结果汇总

### 9.2 首阶段不应优先做

1. 完整多 Agent 系统
2. 大型插件市场
3. 企业后台控制面
4. 复杂远程协作与分布式编排
5. 花哨品牌包装和重动效

说明：

- 这里的“不优先做完整多 Agent 系统”并不意味着不做多 Agent
- 而是指 **不在首阶段直接做复杂的远程、分布式、自治型大规模多 Agent 平台**
- V1 首阶段仍然应把“**多个本地大模型驱动的 subagent 协同**”作为核心特色能力之一

---

## 10. 与其他文档关系

本文件是 V1 文档集中的背景层文档，建议阅读顺序为：

1. `V1/docs/project-background.v1.zh-CN.md`
2. `V1/docs/product-plan.v1.zh-CN.md`
3. `V1/docs/design-system.v1.zh-CN.md`
4. `V1/docs/event-protocol.v1.zh-CN.md`
5. `V1/docs/task-state.v1.zh-CN.md`
6. `V1/docs/permission-model.v1.zh-CN.md`

随后再进入：

- bootstrap
- tool system
- state store
- services layer
- terminal UI architecture
- review / plugin / sandbox / multi-agent
