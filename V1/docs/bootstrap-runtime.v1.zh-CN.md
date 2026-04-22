# V1 Bootstrap / Runtime 装配规范

---

## 1. 文档目标

本文件定义 V1 的启动、初始化、装配与运行时边界。

它回答的问题是：

- V1 进程启动时先做什么，后做什么
- 哪些模块在 bootstrap 阶段装配
- 哪些能力属于运行时注入，而不是静态硬编码
- CLI、IDE Bridge、Web 是否共享同一套核心初始化流程

本文件对应 Claude Code 架构中的：

- CLI Entry
- Init / Bootstrap
- Services 初始化
- State 初始化

---

## 2. 总体原则

### 2.1 启动不是业务逻辑

Bootstrap 负责：

- 发现环境
- 加载配置
- 创建依赖容器
- 初始化服务
- 装配核心引擎
- 选择接入层

Bootstrap 不负责：

- 处理业务请求
- 渲染 UI
- 执行工具

### 2.2 单一启动管线

CLI、IDE Bridge、Web 三个入口可以有不同的外层命令，但必须共享同一条核心装配管线。

禁止：

- CLI 自己初始化一套 services
- IDE 再初始化另一套 services
- Web 再偷偷走第三套逻辑

### 2.3 运行时注入优先

以下能力必须通过 bootstrap 注入，而不是在业务代码里 `new`：

- QueryEngine
- Tool Registry
- Permission Engine
- Model Gateway
- MCP Client Manager
- Memory Service
- Analytics
- Store

---

## 3. 启动阶段划分

### 3.1 Phase 1：Process Bootstrap

职责：

- 读取命令行参数
- 读取环境变量
- 检测运行模式
- 建立 traceId / process metadata

输出：

- `BootstrapRequest`

### 3.2 Phase 2：Config Resolution

职责：

- 解析配置文件
- 合并环境变量覆盖
- 合并 CLI 参数覆盖
- 解析 feature flags

输出：

- `ResolvedConfig`

### 3.3 Phase 3：Environment Discovery

职责：

- 发现 workspace / cwd / active project
- 检测终端能力
- 检测 IDE / bridge 宿主上下文
- 检测 provider 可用性

输出：

- `RuntimeEnvironment`

### 3.4 Phase 4：Service Container Build

职责：

- 创建依赖容器
- 初始化 service 单例
- 注册 provider adapters
- 注册 telemetry hooks

输出：

- `RuntimeContainer`

### 3.5 Phase 5：Core Assembly

职责：

- 装配 QueryEngine
- 装配 Tool Runtime
- 装配 Permission Pipeline
- 装配 State Store

输出：

- `RuntimeKernel`

### 3.6 Phase 6：Surface Attach

职责：

- 启动 CLI surface
- 或挂接 IDE bridge
- 或挂接 Web surface

输出：

- `RunningSurface`

---

## 4. 核心启动对象

### 4.1 BootstrapRequest

```ts
type BootstrapRequest = {
  argv: string[]
  env: Record<string, string | undefined>
  cwd: string
  surface: 'cli' | 'ide-bridge' | 'web' | 'print'
  debug: boolean
}
```

### 4.2 ResolvedConfig

必须包含：

- provider config
- permission mode
- feature flags
- telemetry config
- plugin config
- workspace defaults

### 4.3 RuntimeEnvironment

至少包含：

- platform
- shell
- workspace root
- git root
- terminal capability
- IDE host metadata
- sandbox availability

### 4.4 RuntimeContainer

至少包含：

- `logger`
- `telemetry`
- `modelGateway`
- `mcpManager`
- `memoryService`
- `compressionService`
- `analyticsService`
- `pluginManager`

### 4.5 RuntimeKernel

至少包含：

- `queryEngine`
- `toolRuntime`
- `permissionEngine`
- `stateStore`
- `reviewModel`
- `projectRouting`

---

## 5. 配置合并优先级

建议优先级：

1. CLI flags
2. Environment variables
3. User config file
4. Workspace config file
5. Product defaults

必须保证：

- 最终配置可回显
- 敏感信息脱敏
- 可写入审计日志

---

## 6. 服务初始化顺序

推荐顺序：

1. logging / telemetry
2. config validation
3. provider registry
4. model gateway
5. mcp / lsp managers
6. memory / compact / analytics
7. permission engine
8. tool registry
9. query engine
10. state store
11. render adapter

原因：

- 先有日志和配置校验，后续错误才能解释
- 先有 provider 与 services，核心引擎才能注入依赖
- 先有核心引擎和 store，UI 才有状态可消费

---

## 7. Surface 启动策略

### 7.1 CLI

CLI 是 V1 首个主入口，应直接挂到：

- React + Ink
- RuntimeKernel
- State Store

### 7.2 IDE Bridge

IDE Bridge 不直接持有业务逻辑，只持有：

- bridge transport
- kernel handle
- event subscription

### 7.3 Web

Web 仅作为另一层 surface，不应拥有单独的 QueryEngine 实现。

---

## 8. Debug / Audit / Analytics 启动策略

### 8.1 Debug

debug 模式只影响：

- 额外事件输出
- disclosure 内容
- 日志详细度

debug 模式不应改变：

- 权限决策
- 状态机
- 工具执行结果

### 8.2 Audit

审计能力默认启用最小集：

- permission decision
- tool side effect
- task lifecycle

### 8.3 Analytics

analytics 必须 fire-and-forget，不得阻塞 query 主链路。

---

## 9. 故障与降级

### 9.1 Bootstrap 失败

若 bootstrap 失败，应尽快 fail fast，并明确失败位置：

- config error
- provider init error
- workspace detect error
- service build error

### 9.2 服务降级

允许以下服务失败后降级：

- analytics
- memory
- compact
- optional MCP

不允许静默降级的：

- model gateway
- permission engine
- state store

---

## 10. 测试要求

至少覆盖：

1. config precedence
2. missing provider config
3. invalid workspace root
4. CLI surface bootstrap
5. IDE bridge bootstrap
6. optional services degrade correctly
7. debug mode does not change execution semantics

---

## 11. 与其他文档关系

本文件与以下文档配套：

- `V1/docs/product-plan.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/services-layer.v1.zh-CN.md`

本文件解决的是：

- “系统怎么被装起来”

而不是：

- “任务怎么流转”
- “事件怎么表达”
- “UI 怎么渲染”
