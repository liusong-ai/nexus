# V1 版本项目计划

---

## 0. 结论先行

### 0.1 本轮核心判断

V1 不建议继续在当前 Python 架构上做“原地大重构”，而应采用：

- **新项目 / 新代码骨架**
- **TypeScript-first**
- **React + Ink 终端 UI**
- **当前 Nexus 仓库作为参考实现与能力来源**

换句话说，V1 的目标不是把当前项目“修到像 Claude Code”，而是：

- 提炼当前项目里已经验证有效的能力
- 丢弃 V0 阶段为了快速验证而形成的结构性耦合
- 用更适合 Agent 平台化演进的语言、UI 宿主和模块边界重新搭建

### 0.2 为什么不继续在当前项目原地重构

当前仓库的价值在于：

- 已验证的功能方向
- 已踩过的坑
- 已形成的测试资产
- 项目路由、索引、权限、Agent、扩展、UI 等经验

但它也存在明显的 V0/V0.5 特征：

- CLI、API、Agent、UI、扩展宿主耦合较深
- Python 在复杂事件流、插件契约、前端状态同构上不如 TypeScript 顺手
- Web UI 与 VS Code 扩展虽然已逐步收敛，但共享核心状态机仍然较弱
- 当前结构更像“持续长出来的系统”，不是“为平台化而设计的系统”

因此，V1 更合理的路线是：

1. 将当前项目视为 **参考实现 / 迁移参考 / 能力样本库**
2. 在新项目中重新定义：
   - 事件协议
   - QueryEngine
   - Tool Runtime
   - Permission Pipeline
   - UI 设计系统
3. 按阶段回收当前项目中的成熟能力

### 0.3 当前项目在 V1 中的角色

当前 Nexus 项目不废弃，但角色发生变化：

- **短期**：继续作为运行中的产品原型和需求验证场
- **中期**：作为 V1 的功能行为参考与迁移验证源
- **长期**：保留为 legacy/reference repo，或拆成共享服务模块供 V1 复用

---

## 1. 设计目标与约束

### 1.1 业务目标

构建一个可在 CLI 与 IDE 中统一运行的 AI 编程代理平台，支持以下核心能力：

- 多轮对话与代码编辑协作
- 工具调用（文件、搜索、Shell、Web、子 Agent）
- 多执行模式（交互、无头、桥接、协调器）
- 企业可控的权限、安全与审计
- 可扩展的插件、Skill、命令生态
- **多 Agent 协同与多本地模型协作**
  - 主 Agent 负责规划与协调
  - SubAgent 可绑定不同本地模型执行不同子任务
  - 同一任务可按能力路由给多个本地模型协同完成

### 1.2 产品目标

V1 不只是“能跑”，而是要具备产品级体验：

- CLI 与 IDE 共享同一套核心引擎
- 用户默认只看到最少必要控制项
- 所有修改流统一进入 review/apply/revert 语义
- 项目、模型、上下文、权限的状态始终清晰可信
- debug/disclosure 与日常使用体验分层，不互相污染
- 在本地环境下可稳定组织多个 subagent 与多个本地模型协同，而不是单模型串行硬撑所有任务

### 1.3 非功能目标（SLO / SLA 导向）

- **启动延迟**：首个可交互提示符 < 500ms（本地常见工程规模）
- **交互延迟**：流式首 token 响应尽量 < 1.5s（网络相关）
- **稳定性**：关键路径失败可降级，单点故障不导致会话中断
- **安全性**：默认 fail-closed，敏感操作显式授权
- **可观测性**：关键链路可追踪、可审计、可回放

### 1.4 设计约束

- 新项目优先采用 TypeScript 统一核心逻辑与前端宿主语言
- 终端与 IDE 必须复用同一个核心引擎，避免业务逻辑分叉
- 所有外部依赖需可替换（Provider、存储、权限后端、桥接协议）
- 单代码库支持多产品变体（公开版、内部版、Bridge 版等）
- UI 风格必须有统一设计规范文件，禁止边做边长

---

## 2. V1 技术路线结论

### 2.1 语言选择

**主语言：TypeScript（strict 全开）**

原因：

- 更适合复杂事件模型、插件契约、渲染状态机
- 与 React / Ink / VS Code Extension 生态天然一致
- 对 QueryEvent、ToolResult、PermissionDecision、TaskState 等复杂域模型更容易做类型治理
- 便于 CLI、IDE Bridge、Webview、SDK 共用同一套类型与协议

### 2.2 运行时与构建

- **运行时**：Bun 为主，Node 兼容为辅
- **构建**：Bun bundler + Feature Flag + DCE
- **测试**：Vitest / Node test / Playwright（按层引入）

原则：

- 不把运行时差异渗透到业务逻辑
- 业务逻辑优先运行在标准 TS/JS 抽象之上
- 构建层承担变体裁剪，不把条件分支散落在核心引擎

### 2.3 UI 技术路线

- **终端 UI**：React + Ink
- **IDE / Webview UI**：React
- **共享**：
  - 事件协议
  - 状态模型
  - 设计 token
  - 文案与交互语义

### 2.4 为什么 V1 不再以 Python 为核心语言

这不是否定 Python，而是承认其更适合：

- RAG/embedding/索引原型
- 服务脚本
- 数据处理
- AI 工具原型与实验

但对 V1 目标来说，TS 更适合承载：

- 统一 UI / CLI / IDE 协议
- 类型稳定的 Agent 事件系统
- 插件生态与扩展点定义
- React + Ink 的状态驱动渲染

因此，V1 的建议是：

- **TS 做核心引擎**
- Python 逻辑若有保留，退化为服务型依赖或迁移参考，不再作为 V1 核心组织语言

---

## 3. 系统上下文与边界

### 3.1 系统边界内

- QueryEngine（会话状态机）
- Tool Runtime（工具注册、执行、并发调度）
- Permission Pipeline（权限裁决）
- Session / Task Store（状态树）
- Render Adapter（CLI / IDE / Web）
- Service Layer（Model API / MCP / Compression / Analytics）
- Plugin / Skill / Command Extension Host

### 3.2 系统边界外

- LLM Provider（Anthropic / Bedrock / Vertex / OpenAI-compatible）
- IDE 宿主（VS Code / JetBrains）
- OS 与文件系统
- 企业策略系统（MDM、组织策略）
- 外部监控与日志系统

### 3.3 角色与接口

- **终端用户**：通过 REPL 与命令交互
- **IDE 用户**：通过 Bridge 协议与扩展面板交互
- **企业管理员**：配置权限、审计、策略
- **外部系统**：通过 SDK / Print 模式集成

---

## 4. 总体架构设计

### 4.1 分层架构

```text
┌──────────────────────────────────────────────────────────────┐
│ Access Layer                                                │
│ CLI REPL / SDK Print / IDE Bridge / Coordinator             │
├──────────────────────────────────────────────────────────────┤
│ Orchestration Layer                                         │
│ QueryEngine / Task Graph / Command Dispatcher / Session FSM │
├──────────────────────────────────────────────────────────────┤
│ Capability Layer                                            │
│ Tool Runtime / Permission Pipeline / Hook / Skill / Plugin  │
├──────────────────────────────────────────────────────────────┤
│ Service Layer                                               │
│ Model Gateway / MCP / Context Compact / Analytics           │
├──────────────────────────────────────────────────────────────┤
│ Foundation Layer                                            │
│ FS / Shell / Network / Keychain / Telemetry / Config        │
└──────────────────────────────────────────────────────────────┘
```

### 4.2 核心设计原则

- **单引擎多入口**：CLI / IDE / SDK 复用同一套 QueryEngine
- **事件协议先行**：所有输入输出先定义事件与契约，再做 UI
- **安全左移**：权限、校验、审计在执行前生效
- **流式优先**：统一 AsyncGenerator / Event Stream 抽象承载输出、进度、取消
- **不可变状态**：状态变更集中化，避免隐式副作用
- **渲染与逻辑解耦**：任何 UI 都只消费事件与状态，不参与业务判断
- **编译时裁剪**：Feature Flag + DCE 保障变体隔离

---

## 5. 核心子系统设计

### 5.1 QueryEngine

职责：

- 将用户输入转化为模型请求
- 解析流式响应并触发工具调用
- 管理任务状态机、上下文预算、降级与恢复

关键机制：

- 单一事件总线：`QueryEvent`
- 任务状态机：`pending / thinking / planning / acting / waiting_approval / reviewing / completed / cancelled / errored`
- 上下文预算管理（token 上限、压缩触发阈值、续接点）

设计要点：

- QueryEngine 只负责逻辑事件，不负责终端或 IDE 的具体渲染
- 错误恢复、压缩和重试策略参数化
- 所有出口都必须附带 trace / task metadata
- QueryEngine 必须支持将子任务路由到不同 Agent 执行器和不同模型能力画像，而不是默认所有轮次都绑定同一模型

### 5.2 Tool Runtime

职责：

- 工具注册、Schema 校验、执行与进度流式输出
- 并发调度（读并行、写串行）
- 工具后置上下文修正（Context Modifier）

关键机制：

- `defineTool()` 统一接口
- 三层并发模型：
  - 只读并发
  - 写入串行
  - modifier 串行应用
- 工具结果与副作用分离：`result + sideEffect + contextModifier`

设计要点：

- 工具默认不并发、不只读，显式声明后再放宽
- 工具侧禁止绕过权限通道直接执行危险操作

### 5.2A Agent Runtime / SubAgent Coordination

职责：

- 管理主 Agent 与 SubAgent 的任务树
- 将不同子任务分派给不同能力画像的本地模型
- 汇总子任务结果并回收到主任务上下文

关键机制：

- `delegate()` / `fork()` / `subtask()` 统一接口
- 按任务类型进行模型路由，例如：
  - 结构分析模型
  - 代码生成模型
  - 长上下文总结模型
  - 轻量快速检查模型
- 子任务结果结构化回收，而不是自由文本拼接

设计要点：

- 多 Agent 协同是 V1 的核心特色，不是附加功能
- “多个本地模型协同”优先于“单模型万能假设”
- 首阶段支持本地多模型协同即可，不要求一开始就做复杂远程分布式编排

### 5.3 Permission Pipeline

职责：

- 将“工具意图”转为“策略决策”（allow / deny / ask）
- 支持 Interactive / Worker / Coordinator 不同上下文
- 记录拒绝、升级与 override 路径，便于审计

关键机制：

- ResolveOnce 竞争收敛，防止多源审批竞态
- Hook / 分类器 / 用户确认的分层处理
- 只读模式与策略模式（auto / interactive / custom）统一裁决

设计要点：

- 决策与执行解耦
- 所有高风险操作必须产生日志化决策记录

### 5.4 Service Layer

职责：

- 适配多模型 Provider
- 管理 MCP 生命周期
- 提供上下文压缩、实验开关、分析上报

关键机制：

- Provider 工厂 + 统一消息规范化边界
- 压缩策略级联（失败可回退）
- fire-and-forget 分析上报（不阻塞主流程）

设计要点：

- 服务接口稳定，协议差异在 Adapter 层屏蔽
- 外部依赖统一注入
- 必须支持多模型能力画像与本地模型路由，以支撑 subagent 在不同模型之间协同分工

### 5.5 Session / Task Store

职责：

- 维护全局状态树与会话快照
- 支持恢复、回放、历史聚合、任务列表

关键机制：

- 不可变状态更新
- selector 派生读模型
- task log / event log 双轨存储

设计要点：

- UI 读取状态，不直接修改业务对象
- 所有关键状态变更具备 time-travel / replay 可能性

### 5.6 Render Adapter

职责：

- 将 QueryEvent 映射为 CLI / IDE / Web 的具体表现
- 不参与业务推理

设计要点：

- CLI 和 IDE 是不同 adapter，不是不同引擎
- 任何“当前在做什么”的展示必须来自统一 task/event 协议

---

## 6. 关键数据流设计

### 6.1 端到端主流程

1. 接入层接收输入（CLI / IDE / SDK）
2. QueryEngine 构建上下文并发起模型请求
3. 模型流式返回事件（文本 / 工具调用 / reasoning）
4. Tool Runtime 执行工具并输出进度
5. Permission Pipeline 在执行前裁决
6. 工具结果回写消息流并应用 Context Modifier
7. Render Adapter 逐步更新 UI，Store 持久化会话与任务状态

### 6.2 数据契约

- **内部消息模型**：保留上下文元数据（modifier、traceId、taskId）
- **Provider 消息模型**：面向外部 API 的协议格式
- **事件模型**：渲染无关、可复放、可序列化
- **决策模型**：权限裁决与审计可追踪

原则：

- 内部模型是唯一事实来源
- 外部协议全部通过映射适配
- UI 只能读事件与状态，不能反推业务语义

---

## 7. 可靠性与容错设计

### 7.1 错误分级与恢复

- L1-L2：流式回退、上下文折叠
- L3-L5：压缩与续接策略
- L6-L7：钩子阻塞处理、预算触发续接

### 7.2 失效隔离

- 工具失败不直接导致会话终止
- 分析与统计链路异步隔离
- 权限路径按处理器隔离，避免串扰

### 7.3 幂等与一致性

- Context Modifier 延迟队列 + 顺序应用，保证确定性
- 写操作串行化，降低并发写冲突
- 任务取消、审批、回滚统一进入状态机，而不是各自为政

---

## 8. 安全与合规设计

### 8.1 安全分层

1. 配置策略层（allow / deny / ask）
2. 自动分类层（低风险自动化）
3. Hook 扩展层（企业定制策略）
4. 用户确认层（交互审批）
5. 工具验证层（命令 / 路径 / 内容检查）
6. 审计追踪层（拒绝记录、事件日志）

### 8.2 重点控制面

- Shell 工具：注入检测、混淆检测、只读强制
- 文件工具：设备路径封锁、敏感内容检测
- 网络工具：SSRF、内网访问、协议白名单
- 记忆系统：密钥泄露防护、范围隔离

### 8.3 安全默认值

- 默认 deny-by-default（或 ask-by-default）
- 默认关闭高风险扩展能力，按策略白名单开启

---

## 9. 扩展性设计

### 9.1 扩展点定义

- 工具扩展：标准化 `defineTool()` 接口
- 命令扩展：命令注册与可用性过滤
- Skill 扩展：声明式工作流注入
- 插件扩展：技能、钩子、MCP Server、命令、视图组合

### 9.2 变体管理

- 使用 Feature Flag + DCE 生成不同部署变体
- 内部能力采用编译期移除，而不是运行时隐藏

### 9.3 V1 与当前仓库的关系

V1 需要明确拆分：

- **参考能力**：从当前 Nexus 仓库抽象出来的成熟能力
- **直接迁移能力**：逻辑可以直接搬运的部分
- **仅作参考，不直接迁移**：结构上耦合过深的旧实现

建议分为三类：

1. **可迁移**
   - 项目路由经验
   - 索引健康状态语义
   - Agent 审批 / cancel / rollback 经验
   - file_change / review changes 语义
2. **可参考**
   - Web UI 交互经验
   - VS Code 扩展行为与失败案例
   - 测试资产
3. **应重做**
   - 现有 CLI 主入口
   - 现有 `agent.py` 超大聚合逻辑
   - 现有扩展宿主/渲染耦合结构

---

## 10. 可观测性与运维设计

### 10.1 指标体系

- 体验指标：首帧时间、首 token、工具耗时、会话成功率
- 可靠性指标：错误分级分布、重试命中率、降级命中率
- 安全指标：高风险请求次数、拒绝率、策略命中率

### 10.2 追踪与审计

- 关键链路埋点：Query、Tool、Permission、Render
- 会话级 traceId 贯穿日志
- 决策日志可回放（含输入摘要、决策来源、最终动作）

### 10.3 调试模式分层

必须从一开始区分：

- **用户模式**：只显示完成任务所需的最小信息
- **调试模式**：显示 task state、tool trace、audit、decision trace
- **审计模式**：用于企业回放与合规归档

---

## 11. 设计系统与风格标准

### 11.1 设计系统要求

V1 必须有独立设计文件，作为终端与 IDE UI 的统一规范源。

推荐新增并长期维护：

- `docs/design-system.v1.zh-CN.md`

该文件应覆盖：

- 设计 token（颜色、间距、层级、边框、状态色）
- 信息密度等级
- 消息 / thinking / review / approval / error 的标准样式
- CLI（Ink）与 IDE（React）之间的视觉同构规则
- 空状态、错误状态、加载状态、debug disclosure 的统一语义

### 11.2 风格建议

风格建议采用：

- **终端侧**：Chalk 风格语义化状态色 + React/Ink 组件约束
- **IDE / Webview 侧**：克制、低装饰、信息分层明确、状态优先

原则：

- 不追求花哨
- 不追求“多按钮控制台”
- 强调“任务状态清晰、修改可审阅、权限可理解”

### 11.3 风格约束原则

- 状态色必须语义化，不允许业务层硬编码颜色
- 所有审阅流统一使用 `Review changes`
- 所有任务流统一使用一套状态词
- 调试信息默认折叠，永不抢主叙事

---

## 12. 仓库与工程结构建议

### 12.1 仓库策略

建议：

- **新建 V1 仓库**
- 当前 Nexus 仓库继续保留，作为参考与迁移样本

不建议：

- 在当前 Python 仓库里直接把 V1 全部继续长下去

### 12.2 推荐仓库结构

```text
agent-v1/
  apps/
    cli/
    ide-bridge/
    web/
  packages/
    core/
    query-engine/
    tool-runtime/
    permission-pipeline/
    services/
    design-system/
    plugin-sdk/
    config/
    telemetry/
  docs/
    v1/
      product-plan.v1.zh-CN.md
      design-system.v1.zh-CN.md
    event-protocol.v1.md
    task-state.v1.md
    permission-model.v1.md
```

### 12.3 Monorepo 原则

- 多入口共享 `packages/core`
- 所有 UI 入口共享 design tokens 和事件协议
- 禁止业务逻辑直接依赖某个 UI 宿主

---

## 13. 交付与演进路线

### 13.1 里程碑

- **M0（方案冻结）**
  - 完成 V1 产品计划
  - 完成设计系统文档
  - 完成事件协议 / 任务状态 / 权限模型文档

- **M1（核心可用）**
  - 新仓库初始化
  - QueryEngine 最小闭环
  - Tool Runtime 最小闭环
  - Permission 最小闭环
  - 基础 CLI REPL 跑通
  - 单主 Agent + 单 SubAgent 最小协同链路跑通
  - 至少支持两个本地模型的任务级路由

- **M2（工程可用）**
  - React + Ink 终端 UI
  - IDE Bridge 最小版本
  - Review changes / approval / cancel / rollback 跑通
  - 压缩 / 降级完整链路
  - 多 SubAgent 协同
  - 多模型选择、路由、能力探测与回退

- **M3（企业可用）**
  - 策略管理
  - 审计与回放
  - 插件生态
  - 远程协作 / Coordinator

### 13.2 风险与缓解

- **复杂度风险**：子系统多、耦合高  
  缓解：接口契约测试 + 架构守护规则 + ADR

- **安全风险**：工具执行面广  
  缓解：默认保守策略 + 分层防御 + 红线审计

- **性能风险**：大项目上下文成本高  
  缓解：缓存、惰性加载、并发控制、压缩级联

- **重构漂移风险**：新项目容易再次长成“大杂烩”  
  缓解：先定协议、先定层次、再开始编码

---

## 14. 先做什么，不做什么

### 14.1 下一步必须先做的

1. 完善 V1 项目计划
2. 新增设计系统文档
3. 新增事件协议文档
4. 新增任务状态机文档
5. 新增权限模型文档
6. 再决定是否初始化新仓库

### 14.2 当前阶段不要做的

- 不要继续在旧仓库里大面积替换现有核心实现
- 不要先做 UI 样式而没有设计规范
- 不要先做插件系统而没有稳定事件协议
- 不要先写 Bridge 而没有统一 QueryEngine 状态机

---

## 15. 方案总结

从架构与工程双重视角看，V1 的正确方向不是“继续在当前 Python 项目上打磨”，而是：

- 以当前项目为参考实现
- 以 TypeScript 为核心语言重建系统
- 以 React + Ink 为统一 UI 架构
- 以独立设计系统文件统一交互与视觉语义
- 以新仓库承载 V1，避免旧结构历史包袱持续放大

V1 的目标不是更像一个“功能集合”，而是更像一个：

- 平台化
- 可扩展
- 可审计
- 可维护
- 真正产品级的 AI 编程代理系统

---

## 16. 从当前 Nexus 到 V1 的迁移与参考映射

### 16.1 迁移总原则

V1 不是对当前仓库做“文件级平移”，而是对其进行：

- 能力抽取
- 经验复盘
- 协议重建
- 交互重塑

因此，迁移时必须先回答四个问题：

1. 当前能力是否值得保留？
2. 值得保留的是“行为语义”还是“具体实现”？
3. 它在 V1 中应归属哪个包？
4. 它是否会把旧架构耦合一并带入新系统？

### 16.2 能力迁移分类表

| 当前能力 | 当前仓库位置 | V1 处理方式 | 说明 |
|---|---|---|---|
| 项目路由 / workspace 解析 | `nexus/core/project.py` | 行为迁移 | 保留解析规则与失败案例，不复制 Python 实现 |
| 仓库检查 / grounding guardrails | `nexus/api/agent.py` | 协议重建 | 提炼成 `repository inspection + verified fact schema` |
| Agent 审批 / cancel / rollback | `nexus/api/agent.py` + 扩展端 | 行为迁移 + 状态机重做 | 这是 V1 的重点输入，不应直接搬实现 |
| Web UI / VS Code 的 review changes 语义 | `nexus/ui/web.py` / `vscode-extension/*` | 交互语义迁移 | 保留命名与流程经验，重新实现组件 |
| 索引健康状态语义 | `nexus/api/server.py` / `nexus/ui/web.py` | 行为迁移 | `indexed / stale / empty / not indexed` 应保留 |
| 当前 CLI 启动与进程编排 | `nexus/cli.py` | 不迁移 | 仅作失败经验参考，不作为 V1 起点 |
| 当前 Web UI DOM/模板结构 | `nexus/ui/web.py` | 不迁移 | V1 应基于 React 重做，而不是继续模板扩展 |
| VS Code 扩展 patch/apply/revert 经验 | `vscode-extension/extension.js` | 语义迁移 | Diff-first 流程可保留，代码需按新架构重做 |
| 测试资产与失败样例 | `tests/unit/*` | 用例迁移 | 用例价值很高，可转成 V1 契约测试 |

### 16.3 Legacy 参考清单

V1 立项后，建议把当前仓库中最值得参考的部分整理成一份单独的 `legacy-reference.md`，至少包含：

- 项目绑定错误与修复历史
- 模型显式覆盖失败案例
- Review changes 设计演变
- 审批 / cancel / rollback 设计演变
- VS Code 扩展在 editor-native 集成上的经验
- Web UI 在 chat-first 收敛上的经验

这样可以把“踩坑历史”从源代码中提炼出来，避免新项目重复犯错。

---

## 17. V1 工程拆分与包边界

### 17.1 推荐 Monorepo 包边界

建议将 `agent-v1/` 组织为以下分层：

```text
apps/
  cli/
  ide-bridge/
  web/
packages/
  types/
  event-protocol/
  task-state/
  query-engine/
  tool-runtime/
  permission-pipeline/
  services/
  project-routing/
  review-model/
  design-system/
  plugin-sdk/
  testing/
```

### 17.2 依赖方向约束

必须遵守：

- `apps/*` 只能依赖 `packages/*`
- `design-system` 不依赖业务包
- `event-protocol` 与 `task-state` 不依赖 UI 包
- `query-engine` 不能依赖具体 UI 宿主
- `tool-runtime` 不能反向依赖 `query-engine`
- `services` 不能依赖 `apps/*`

建议形成一条硬规则：

- **越靠近 UI，越不能定义业务语义**
- **越靠近核心，越不能直接依赖具体宿主**

### 17.3 包职责说明

| 包 | 责任 |
|---|---|
| `types` | 全局基础类型、通用 Result/Error、品牌类型 |
| `event-protocol` | QueryEvent、ToolEvent、ApprovalEvent、ReviewEvent 等事件契约 |
| `task-state` | 任务状态机、状态迁移规则、任务读模型 |
| `query-engine` | 会话循环、模型交互、上下文预算、事件发射 |
| `tool-runtime` | 工具注册、校验、执行、并发调度、副作用模型 |
| `permission-pipeline` | allow/deny/ask、策略解析、审批竞态收敛 |
| `services` | Model gateway、MCP、compression、analytics |
| `project-routing` | 工作区识别、项目身份、repo root 解析 |
| `review-model` | patch / diff / apply / revert / changeset 抽象 |
| `design-system` | token、文案、UI primitives、风格映射 |
| `plugin-sdk` | 扩展点、插件清单、技能/命令/钩子接口 |
| `testing` | 契约测试工具、fixtures、golden events、integration harness |

---

## 18. 关键协议优先级与文档包

### 18.1 必须先完成的协议文档

在开始任何 V1 代码之前，必须先补齐以下规范：

1. `docs/event-protocol.v1.zh-CN.md`
2. `docs/task-state.v1.zh-CN.md`
3. `docs/permission-model.v1.zh-CN.md`
4. `docs/review-model.v1.zh-CN.md`
5. `docs/plugin-sdk.v1.zh-CN.md`

### 18.2 各协议需要回答的问题

#### 事件协议

- 事件有哪些一级类别？
- 每个事件的 payload schema 是什么？
- 哪些字段是必填？
- 哪些字段用于 UI，哪些用于审计？
- 事件是否允许重放和序列化？

#### 任务状态机

- 合法状态有哪些？
- 哪些状态可重入？
- 审批、取消、失败、重试如何迁移？
- 一个任务对应多少事件流？

#### 权限模型

- 哪些工具行为属于只读 / 写入 / 网络 / 高风险？
- `allow / deny / ask` 的优先级如何判定？
- 用户审批、策略审批、Hook 审批如何合并？
- 日志中最小必须记录哪些字段？

#### Review 模型

- `snippet / patch / file_change / worktree_change` 是否统一成单一模型？
- 接受 / 拒绝 / 回滚 的粒度是什么？
- “应用到编辑器”与“应用到仓库”是否使用同一语义？

#### Plugin SDK

- 插件能注册什么？
- 插件对 QueryEngine 和 Tool Runtime 的可见边界在哪里？
- 如何防止插件绕过权限与审计？

---

## 19. V1 第一阶段实施蓝图

### 19.1 Phase A：协议冻结

交付物：

- 事件协议文档
- 任务状态机文档
- 权限模型文档
- Review 模型文档
- 设计系统文档

完成标准：

- 所有高层概念有统一命名
- CLI / IDE / Web 不再各自定义状态语义
- V1 的最小核心接口可以写出类型定义

### 19.2 Phase B：核心骨架

交付物：

- `query-engine` 最小可运行骨架
- `task-state` 最小状态机
- `event-protocol` 最小类型包
- `tool-runtime` 最小工具注册与执行能力
- `permission-pipeline` 最小 allow/deny/ask 流

完成标准：

- 能在无 UI 的情况下跑一轮最小 query -> tool -> approval -> result 流
- 所有输出均为结构化事件，而不是 UI 文本

### 19.3 Phase C：终端优先 MVP

交付物：

- React + Ink CLI
- 基础 composer
- 基础 task strip
- Review changes MVP
- Approval card MVP

完成标准：

- 可以作为第一个真实用户可操作入口
- 不依赖 IDE 即可验证完整任务流

### 19.4 Phase D：IDE Bridge MVP

交付物：

- VS Code / IDE bridge 协议最小版本
- editor-native actions
- diagnostics quick fix
- changes review 对接

完成标准：

- IDE 只是 adapter，不再承载核心业务逻辑

---

## 20. 不做清单（V1 首阶段）

### 20.1 明确不优先做的内容

- 不先做复杂多 Agent 编排
- 不先做企业后台管理界面
- 不先做花哨动效和品牌包装
- 不先做大而全插件市场
- 不先做所有旧能力一比一迁移

说明：

- 这里的“不先做复杂多 Agent 编排”，特指：
  - 远程分布式多 Agent
  - 超大规模 Agent 池
  - 重型协调器平台
- 不包括：
  - 本地多模型驱动的主 Agent + SubAgent 基础协同

后者应视为 V1 的特色能力，而不是后期附属品。

### 20.2 为什么要明确“不做”

因为 V1 当前最重要的不是功能数，而是：

- 统一的核心引擎
- 稳定的协议边界
- 可持续的 UI/IDE 架构
- 不会再次长成“大聚合文件”的工程组织方式

---

## 21. 决策清单（ADR 候选）

V1 立项时，建议最少补这些 ADR：

1. 为什么 V1 采用 TypeScript-first
2. 为什么 CLI 采用 React + Ink
3. 为什么选择新仓库而不是旧仓大重构
4. 为什么事件协议先于 UI 实现
5. 为什么 Review changes 是统一修改语义
6. 为什么权限系统必须 fail-closed
7. 为什么 debug/disclosure 与日常用户模式分层

这些 ADR 不是文书工作，而是为了避免后续又回到”边做边猜”的状态。

---

## 22. 发布与分发计划（Release & Distribution）

### 22.1 目标

让任何人可以通过一条命令安装 Nexus，无需手动克隆仓库、安装依赖或构建源码。

目标用户场景：
- 开发者：`curl | sh` 直接下载二进制
- Node/Bun 生态：`npm install -g @liusong-ai/nexus` 或 `npx @liusong-ai/nexus`
- 自动化/CI：`nexus run` 脚本调用，无 TUI 依赖

---

### 22.2 包名决策（待确认）

当前内部包名 `@nexus-v1/cli` 为私有，发布前需确认公开包名。候选方案：

| 包名 | 说明 |
|------|------|
| `@liusong-ai/nexus` | ✅ 已确认，scoped 包，`npm install -g @liusong-ai/nexus` |

**已确认**：`@liusong-ai/nexus`（scoped 包，账号前缀，已确认可用）。

---

### 22.3 分发策略

采用双轨并行：**二进制优先 + npm 辅助**。

#### 轨道 A：预编译二进制（主推）

- 用 `bun build --compile` 为各平台编译独立二进制（零运行时依赖）
- 上传到 GitLab Releases / GitHub Releases 作为资产
- 提供 `install.sh` 一键安装脚本

支持平台：

| 平台 | Bun 目标 | 二进制名 |
|------|----------|---------|
| macOS Apple Silicon | `bun-darwin-arm64` | `nexus-darwin-arm64` |
| macOS Intel | `bun-darwin-x64` | `nexus-darwin-x64` |
| Linux x64 | `bun-linux-x64` | `nexus-linux-x64` |
| Linux arm64 | `bun-linux-arm64` | `nexus-linux-arm64` |

用户安装命令：
```sh
curl -fsSL https://gitlab.arnas.fun/lsproject/applications/nexus/-/releases/latest/downloads/install.sh | sh
```

#### 轨道 B：npm 包（JS 运行时方案）

- 发布编译后的 JS 产物（非二进制），用户需本地已安装 Bun
- 包体积小（约 2–3 MB），安装快
- 适合已有 Bun/Node 环境的开发者

```sh
npm install -g @liusong-ai/nexus       # 全局安装
npx @liusong-ai/nexus “你的问题”       # 免安装运行
```

`package.json` 修改点：
- 移除 `”private”: true`
- 添加 `”bin”: { “nexus”: “./dist/index.js” }`
- 添加 `”engines”: { “bun”: “>=1.0.0” }`
- 添加 `”files”: [“dist”, “skills”]`
- 添加 `”publishConfig”: { “access”: “public” }`

---

### 22.4 GitLab CI/CD 流水线

文件：`.gitlab-ci.yml`

#### 阶段设计

```
stages:
  - check      # 类型检查（所有 MR）
  - build      # 多平台二进制构建（tag 触发）
  - release    # 上传到 GitLab Releases + npm publish（tag 触发）
```

#### 触发条件

- `check`：每次 push 和 MR
- `build` / `release`：仅在推送 `v*` 格式 tag 时触发（如 `v1.9.0`）

#### 关键 job 伪代码

```yaml
build-darwin-arm64:
  stage: build
  tags: [macos-arm64]          # GitLab runner 需有 macOS arm64 实例
  script:
    - bun install
    - bun run build
    - bun build --compile --target=bun-darwin-arm64 apps/cli/dist/index.js --outfile bin/nexus-darwin-arm64
  artifacts:
    paths: [bin/nexus-darwin-arm64]

build-linux-x64:
  stage: build
  image: oven/bun:latest
  script:
    - bun install
    - bun run build
    - bun build --compile --target=bun-linux-x64 apps/cli/dist/index.js --outfile bin/nexus-linux-x64
  artifacts:
    paths: [bin/nexus-linux-x64]

release:
  stage: release
  needs: [build-darwin-arm64, build-linux-x64, ...]
  script:
    - upload binaries to GitLab Releases via API
    - npm publish (if package name confirmed)
  only: [tags]
```

---

### 22.5 install.sh 安装脚本

逻辑：平台检测 → 从 Releases 下载对应二进制 → 安装到 `~/.local/bin/nexus`

```sh
#!/bin/sh
set -e

REPO=”https://gitlab.arnas.fun/lsproject/applications/nexus”
VERSION=”${NEXUS_VERSION:-latest}”

# 检测平台
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)
case “${OS}-${ARCH}” in
  darwin-arm64)  BINARY=”nexus-darwin-arm64” ;;
  darwin-x86_64) BINARY=”nexus-darwin-x64”   ;;
  linux-x86_64)  BINARY=”nexus-linux-x64”    ;;
  linux-aarch64) BINARY=”nexus-linux-arm64”  ;;
  *) echo “Unsupported platform: ${OS}-${ARCH}”; exit 1 ;;
esac

# 下载并安装
DEST=”${HOME}/.local/bin/nexus”
mkdir -p “$(dirname “$DEST”)”
curl -fsSL “${REPO}/-/releases/${VERSION}/downloads/${BINARY}” -o “$DEST”
chmod +x “$DEST”
echo “nexus installed to $DEST”
```

---

### 22.6 版本管理工作流

```
1. 开发完成 → 更新 apps/cli/src/version.ts + CHANGELOG.md
2. git commit + git push
3. git tag v1.9.0 && git push origin v1.9.0
4. GitLab CI 自动触发：
   ├── 构建各平台二进制
   ├── 创建 GitLab Release（含二进制资产）
   └── npm publish（包名确认后启用）
```

版本号遵循 SemVer：`major.minor.patch`
- `patch`：bug fix、文档更新
- `minor`：新功能（向后兼容）
- `major`：破坏性变更或重大架构调整

---

### 22.7 任务分解（优先级排序）

| 优先级 | 任务 | 说明 |
|--------|------|------|
| P0 | ~~确认公开包名~~ ✅ | `@liusong-ai/nexus` 已确认 |
| P0 | 编写 `.gitlab-ci.yml` | check + build-linux-x64 最小版本 |
| P1 | 编写 `install.sh` | 平台检测 + 下载逻辑 |
| P1 | 调整 `apps/cli/package.json` | 移除 private、添加 bin/files |
| P1 | macOS arm64 CI runner 配置 | 本机或 CI 服务 |
| P2 | npm publish 接入 | 依赖 P0 包名决策 |
| P2 | Linux arm64 构建 | 低优先级，覆盖 ARM 服务器 |
| P3 | Homebrew formula | macOS 用户友好，但维护成本高 |
| P3 | Windows 支持 | Bun 支持 Windows，但 Ink TUI 兼容性待验证 |

---

### 22.8 已知风险与前置条件

| 风险 | 应对 |
|------|------|
| npm 包名已被占用 | 提前查询，备选 scoped 包名 |
| macOS 二进制需代码签名 | Apple Notarization；若无签名，用户需手动 `xattr -d com.apple.quarantine nexus` |
| Bun 跨平台编译稳定性 | 用 `bun build --compile --target` 验证，Linux 可用 Docker |
| GitLab CI runner 无 macOS 实例 | 可临时用本机 runner 或购买 macOS CI 服务 |
| 二进制体积 ~61 MB | npm 单包限制 ~100 MB，可接受；轨道 B（JS 包）体积更小 |
