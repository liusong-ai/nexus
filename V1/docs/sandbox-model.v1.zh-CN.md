# V1 Sandbox Model 规范

---

## 1. 文档目标

本文件定义 V1 的沙箱和执行隔离模型。

它回答：

- 工具执行在哪个安全边界内发生
- 文件、网络、进程、资源如何受控
- sandbox 与 permission 的关系是什么

---

## 2. 关系定义

Permission 决定：

- 能不能做

Sandbox 决定：

- 在什么限制下做

两者不可混淆。

---

## 3. 控制面

V1 sandbox 至少考虑：

- 文件系统边界
- 工作区边界
- 网络访问
- 进程限制
- 资源限制（CPU / memory / time）

---

## 4. 模式建议

建议至少支持：

- no sandbox
- workspace sandbox
- restricted sandbox

---

## 5. 与权限关系

即使 permission allow，也不代表可以在无隔离环境下执行。

高风险动作建议：

- permission allow
- sandbox restricted

---

## 6. 测试要求

至少覆盖：

1. workspace escape blocked
2. sensitive path blocked
3. network restriction honored
4. timeout/resource limit enforced

---

## 7. 与其他文档关系

配套文档：

- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/tool-system.v1.zh-CN.md`
- `V1/docs/bootstrap-runtime.v1.zh-CN.md`
