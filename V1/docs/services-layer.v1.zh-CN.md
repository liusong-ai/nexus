# V1 Services Layer 规范

---

## 1. 文档目标

本文件定义 V1 的服务层边界。

服务层负责：

- 对接外部系统
- 提供核心引擎依赖
- 隔离协议差异
- 控制可选能力的降级

本文件对应 Claude Code 的 Services Layer 图：

- API Client
- MCP
- Memory
- OAuth
- Analytics
- Compact
- Plugin
- LSP

---

## 2. 核心原则

### 2.1 服务层是依赖适配层

它的职责不是组织任务，而是为 QueryEngine 和 Tool Runtime 提供稳定接口。

### 2.2 外部差异在此消化

不同 provider / transport / auth 协议差异，必须在服务层被屏蔽。

### 2.3 可选服务必须可降级

memory、analytics、optional MCP 可以失效后降级；
model gateway 不可以。

---

## 3. 服务清单

建议至少包括：

1. `ModelGateway`
2. `McpManager`
3. `MemoryService`
4. `CompressionService`
5. `AnalyticsService`
6. `PluginHostService`
7. `LspBridgeService`
8. `AuthService`

---

## 4. 服务职责

### 4.1 ModelGateway

职责：

- provider adapter
- model capability detect
- streaming response normalize
- retry / timeout policy

### 4.2 McpManager

职责：

- transport 管理
- server 生命周期
- tool 暴露桥接

### 4.3 MemoryService

职责：

- 会话级记忆
- 项目级记忆
- 记忆检索与写入策略

### 4.4 CompressionService

职责：

- 上下文预算管理
- 压缩、折叠、摘要链路

### 4.5 AnalyticsService

职责：

- 指标采集
- 埋点发送
- 非阻塞上报

### 4.6 PluginHostService

职责：

- 插件发现
- 插件加载
- 插件隔离

### 4.7 LspBridgeService

职责：

- 对接编辑器 / 语言服务器能力
- 统一抽象 diagnostics / symbols / definitions

### 4.8 AuthService

职责：

- OAuth / API key / token 统一管理
- 脱敏与安全存储

---

## 5. QueryEngine 与服务的关系

QueryEngine 不应直接依赖外部 SDK。

它只能依赖服务接口，例如：

- `modelGateway.stream()`
- `memoryService.lookup()`
- `compressionService.compact()`

---

## 6. 降级策略

### 6.1 可降级

- analytics
- memory
- optional mcp
- lsp

### 6.2 不可降级

- model gateway
- auth when required
- permission-adjacent service dependencies

---

## 7. 测试要求

至少覆盖：

1. provider adapter compatibility
2. model fallback
3. mcp optional failure
4. memory unavailable degrade
5. analytics non-blocking behavior

---

## 8. 与其他文档关系

配套文档：

- `V1/docs/bootstrap-runtime.v1.zh-CN.md`
- `V1/docs/product-plan.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
