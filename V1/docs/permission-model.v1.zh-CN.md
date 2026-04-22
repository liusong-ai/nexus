# V1 权限模型规范

---

## 1. 文档目标

本文件定义 V1 的统一权限与审批模型，用于约束：

- 哪些动作可以自动执行
- 哪些动作必须 ask
- 哪些动作必须 deny
- 审批如何进入任务流
- 审计如何记录决策来源

V1 的权限模型必须是：

- fail-closed
- 可解释
- 可审计
- 可扩展

---

## 2. 设计原则

### 2.1 默认保守

如果系统无法明确判断某个动作是否安全，则默认：

- `ask`
- 或 `deny`

绝不允许“判断不清就放行”。

### 2.2 决策与执行分离

权限系统只负责决策：

- allow
- deny
- ask

真正执行由 Tool Runtime 完成。

### 2.3 风险分层优先于工具名分层

不应只按工具名判断风险，而应按：

- 行为类型
- 作用范围
- 副作用强度
- 外部资源访问面

例如：

- `run_command("ls")` 和 `run_command("rm -rf")` 风险不同
- `write_file` 改 README 和改 `.ssh/config` 风险不同

### 2.4 决策必须可追溯

每次最终决策都必须能说明：

- 是谁决定的
- 根据什么规则决定的
- 在什么上下文下决定的

---

## 3. 决策结果模型

### 3.1 三值决策

V1 统一采用三值决策：

- `allow`
- `deny`
- `ask`

### 3.2 决策结构

```json
{
  "decision": "ask",
  "reason": "high-risk-shell-command",
  "resolvedBy": "policy",
  "policyMode": "interactive",
  "riskLevel": "high"
}
```

### 3.3 补充字段

推荐字段：

| 字段 | 说明 |
|---|---|
| `decision` | 最终结果 |
| `reason` | 决策原因 |
| `resolvedBy` | `policy` / `user` / `hook` / `system` |
| `policyMode` | 当前权限模式 |
| `riskLevel` | `low / medium / high / critical` |
| `requestId` | 审批请求 ID |
| `override` | 是否人工覆盖了原策略 |

---

## 4. 风险模型

### 4.1 风险等级

V1 建议采用四级风险：

- `low`
- `medium`
- `high`
- `critical`

### 4.2 常见动作分级建议

| 行为 | 风险等级 | 默认建议 |
|---|---|---|
| 读文件 | low | allow |
| 查索引 / 查符号 | low | allow |
| 列目录 | low | allow |
| 只读 shell 命令 | medium | allow / ask 视模式 |
| 写文件 | high | ask |
| patch / apply / revert | high | ask |
| 删除文件 | high | ask |
| 外网请求 | high | ask |
| 改系统目录 / 用户目录外敏感路径 | critical | deny |
| 执行危险 shell | critical | deny / ask only in explicit override |

### 4.3 风险判定因子

至少考虑：

- 是否写入
- 是否删除
- 是否访问网络
- 是否访问敏感路径
- 是否影响多个文件
- 是否不可逆
- 是否跨工作区

---

## 5. 策略模式

### 5.1 推荐模式

V1 至少支持：

- `readonly`
- `interactive`
- `auto`
- `custom`

### 5.2 模式语义

#### readonly

- 所有写入、删除、网络、高风险命令默认 deny
- 只允许低风险只读行为

#### interactive

- 低风险只读 allow
- 中高风险 ask
- critical 默认 deny 或 ask-with-warning

#### auto

- 仅限明确白名单动作自动 allow
- 其余保持 ask

#### custom

- 由组织策略或用户配置自定义

---

## 6. 决策流水线

### 6.1 统一流水线

推荐顺序：

1. 动作归类
2. 风险评级
3. 静态策略判断
4. Hook / 组织策略判断
5. 用户审批（若需要）
6. 最终决策记录

### 6.2 流水线结构

```text
intent
-> classifier
-> risk evaluator
-> policy resolver
-> hook resolver
-> user approval (optional)
-> final decision
-> audit entry
```

### 6.3 ResolveOnce 约束

一个审批请求只能有一次最终决策。

即：

- 不允许多个 UI 同时重复 resolve
- 不允许 hook 和用户决策竞态覆盖

建议：

- 使用 `ResolveOnce` 语义包装 request

---

## 7. 审批请求模型

### 7.1 请求结构

```json
{
  "requestId": "perm_xxx",
  "taskId": "task_xxx",
  "callId": "call_xxx",
  "toolName": "write_file",
  "summary": "Modify src/app.ts",
  "riskLevel": "high",
  "scope": {
    "workspaceRoot": "/path/to/project",
    "targets": ["src/app.ts"]
  }
}
```

### 7.2 审批 UI 需要的最小信息

- 做什么
- 影响哪里
- 风险级别
- 为什么需要审批
- Allow / Deny

### 7.3 不应默认暴露的信息

- 原始工具 schema
- 内部调试字段
- 冗长命令全文

这些可以放到 disclosure。

---

## 8. 路径与作用域规则

### 8.1 工作区边界

默认权限作用域应绑定当前项目工作区。

禁止：

- 未经明确授权修改工作区外文件
- 未经明确授权读取敏感系统路径

### 8.2 敏感路径

以下路径应默认高风险或拒绝：

- `/etc`
- `~/.ssh`
- `~/.aws`
- `~/.config`
- 凭据文件
- keychain 导出目标

### 8.3 新文件与删除文件

新文件、删除文件必须显式纳入 review / revert 模型。

不能只按“写文件”一笔带过。

---

## 9. Shell 与命令执行规则

### 9.1 Shell 分类

Shell 行为至少分三类：

1. 只读信息查询
2. 工作区内修改
3. 高风险系统级修改

### 9.2 推荐默认策略

| 类型 | 默认策略 |
|---|---|
| 只读查询 | allow / interactive 下自动通过 |
| 工作区修改 | ask |
| 高风险系统修改 | deny 或 ask-with-red-warning |

### 9.3 命令检查

进入审批前应做：

- 注入检测
- 多命令链检测
- 高风险关键字检测
- 工作区逃逸检测

---

## 10. Review / Apply / Revert 与权限关系

### 10.1 生成变更与应用变更分离

V1 应区分：

- 生成候选修改
- 正式应用修改

如果系统支持“先生成后审阅”，则：

- 生成 review item 不等于已写盘
- 应用到仓库或编辑器时才进入更强权限流程

### 10.2 Reject / Revert

拒绝和回滚不应比原动作更宽松。

要求：

- 必须可追踪
- 必须可说明回滚范围
- 对新文件和旧文件区别处理

---

## 11. 审计要求

### 11.1 每次决策都要记日志

至少记录：

- requestId
- taskId
- callId
- toolName
- riskLevel
- decision
- resolvedBy
- reason
- timestamp

### 11.2 审计日志用途

- debug/disclosure
- 企业回放
- 失败调查
- 风险复盘

### 11.3 默认展示层级

- 普通用户：只看审批结论和必要说明
- debug 模式：看完整 decision trace
- audit 模式：看完整记录

---

## 12. 测试要求

权限模型至少应覆盖：

1. readonly 模式拒绝写入
2. interactive 模式高风险进入 ask
3. auto 模式只对明确白名单 allow
4. 高风险命令被正确识别
5. 审批 resolveOnce 生效
6. 审批期间取消任务
7. hook 覆盖策略
8. deny 后不得执行工具

---

## 13. 与其他文档关系

本文件与以下文档配套：

- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/design-system.v1.zh-CN.md`

关系如下：

- 权限模型定义“是否允许做”
- 事件协议定义“如何发出审批事件”
- 状态机定义“等待审批时任务怎么流转”
