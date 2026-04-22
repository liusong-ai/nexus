# V1 Terminal UI Architecture（React + Ink）

---

## 1. 文档目标

本文件定义 V1 终端 UI 的结构，而不是颜色和样式细节。

它回答：

- App.tsx 应该怎么分层
- 哪些是 screen 组件
- 哪些是通用 UI 组件
- 哪些是 global features
- 焦点、键盘、选择、历史、review 如何组织

---

## 2. 总体结构

建议：

```text
App.tsx
  ├─ MainLayout
  │   ├─ Header
  │   ├─ MessagesPane
  │   ├─ ReviewPane
  │   ├─ Composer
  │   └─ StatusBar
  ├─ HistoryPanel
  ├─ CommandPalette
  ├─ ApprovalModal
  └─ DebugOverlay
```

---

## 3. Screen Components

### 3.1 MainLayout

主工作区域。

### 3.2 HistoryPanel

任务/会话恢复入口，而不只是“聊天列表”。

### 3.3 CommandPalette

命令入口、模式切换、跳转。

### 3.4 StatusBar

显示轻量全局状态，不承担调试细节。

---

## 4. UI Components

### 4.1 PromptInput

输入器。

### 4.2 Messages

消息流。

### 4.3 ReviewChanges

唯一的修改审阅入口。

### 4.4 ApprovalCard / ApprovalModal

审批流程组件。

### 4.5 DebugTrace

仅 debug/disclosure 模式可见。

---

## 5. Global Features

建议预留：

- keybindings
- selection model
- focus manager
- modal stack
- command palette

---

## 6. 焦点模型

必须定义统一焦点枚举，例如：

- composer
- messages
- review
- history
- palette
- approval

禁止各组件自己管理完全独立的焦点体系。

---

## 7. 键盘模型

至少定义：

- 全局快捷键
- 上下文快捷键
- review 专属快捷键
- history 专属快捷键

---

## 8. Ink 特殊约束

### 8.1 宽字符兼容

中英文混排必须纳入组件设计。

### 8.2 大列表处理

messages / history / review 必须支持：

- 虚拟化
- 窗口化
- 分页

### 8.3 不要把调试信息常驻

终端界面更应克制，debug 必须是次级层。

---

## 9. 测试要求

至少覆盖：

1. focus switching
2. keyboard routing
3. review pane open/close
4. restore session without fake working
5. mixed-width text rendering

---

## 10. 与其他文档关系

配套文档：

- `V1/docs/design-system.v1.zh-CN.md`
- `V1/docs/state-store.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
