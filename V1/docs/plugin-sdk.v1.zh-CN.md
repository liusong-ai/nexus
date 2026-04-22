# V1 Plugin SDK 规范

---

## 1. 文档目标

本文件定义 V1 的插件与扩展 SDK 边界。

目标：

- 让插件成为正式扩展点
- 不让插件破坏核心架构边界
- 不让插件绕过权限、审计、review 模型

---

## 2. 插件可扩展内容

V1 插件可以注册：

- tools
- commands
- hooks
- skills
- MCP adapters
- review helpers

不应直接注册：

- 核心 QueryEngine 替换
- 核心 state store 替换
- 权限绕过逻辑

---

## 3. 插件清单

建议插件必须提供 manifest：

```json
{
  "name": "example-plugin",
  "version": "0.1.0",
  "tools": [],
  "commands": [],
  "hooks": [],
  "capabilities": []
}
```

---

## 4. 插件运行边界

### 4.1 必须经过宿主

插件不能直接操作核心对象，只能通过 SDK 和 host 提供的接口。

### 4.2 工具必须走 registry

插件工具必须进入统一 Tool Registry。

### 4.3 高风险行为必须走权限管道

插件无权跳过 Permission Pipeline。

---

## 5. Hook 类型

建议支持：

- before tool execute
- after tool execute
- permission classify
- review enrich
- analytics enrich

---

## 6. 技能与插件关系

建议区分：

- Skill：声明式工作流/提示增强
- Plugin：可执行扩展单元

Skill 可由 plugin 提供，但不等价于 plugin。

---

## 7. 安全要求

插件必须：

- 显式声明能力范围
- 显式声明所需权限
- 可被禁用
- 可被审计

---

## 8. 测试要求

至少覆盖：

1. plugin manifest validate
2. tool registration through plugin
3. plugin tool still goes through permission
4. hook ordering
5. plugin disable / unload

---

## 9. 与其他文档关系

配套文档：

- `V1/docs/tool-system.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/services-layer.v1.zh-CN.md`
