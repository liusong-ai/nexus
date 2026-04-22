# V1 设计系统规范（草案）

---

## 1. 文档目标

本文件用于统一 V1 项目的终端 UI、IDE UI 与 Webview UI 的风格语言，避免：

- 边做边长
- 不同界面各自发散
- 控件、颜色、间距、状态词不一致

本文件是以下界面的共同规范源：

- React + Ink 终端 UI
- IDE / Webview React UI
- 调试 / disclosure / review / approval 流程

---

## 2. 设计原则

### 2.1 总原则

- **状态优先**
- **任务优先**
- **修改优先**
- **调试后置**
- **一致优于花哨**

### 2.2 体验原则

- 默认界面只显示完成任务所需的最少信息
- 所有高密度信息必须折叠在 disclosure / debug / review 中
- 不做“控制台式面板堆叠”
- 不做“功能按钮越多越强”的错觉设计

---

## 3. 风格方向

### 3.1 推荐方向

V1 推荐采用：

- **终端侧**：Chalk 风格语义色彩体系
- **IDE / Webview 侧**：低装饰、深色中性、信息分层明确

### 3.2 风格关键词

- 克制
- 专注
- 工程感
- 轻层级
- 可审阅
- 可恢复

### 3.3 避免项

- 大面积饱和蓝色块
- 多层重边框
- 为了“像 AI 产品”而加入过多发光或动效
- 同一条消息下出现多个并行操作面板

---

## 4. 信息层级模型

### 4.1 四层信息

1. **Primary**
   - 用户输入
   - 助手结论
   - 当前状态句

2. **Secondary**
   - Thinking / Working 摘要
   - 项目状态
   - 轻量 meta

3. **Tertiary**
   - Review changes
   - Step log
   - 历史摘要

4. **Debug**
   - audit trace
   - raw tool detail
   - routing / permission detail

### 4.2 默认可见原则

- Primary：默认显示
- Secondary：默认显示，但弱化
- Tertiary：可展开
- Debug：默认隐藏

---

## 5. 设计 Token

### 5.1 颜色语义

- `color.text.primary`
- `color.text.secondary`
- `color.text.muted`
- `color.surface.base`
- `color.surface.raised`
- `color.border.subtle`
- `color.state.info`
- `color.state.success`
- `color.state.warning`
- `color.state.danger`
- `color.state.active`

禁止：

- 在业务组件中直接写颜色值

### 5.2 状态色映射

- `info`：系统提示、次级状态
- `success`：完成、通过、已应用
- `warning`：待审批、需刷新、可疑
- `danger`：失败、拒绝、回滚
- `active`：当前运行中、当前焦点

### 5.3 间距 Token

- `space.xs`
- `space.sm`
- `space.md`
- `space.lg`
- `space.xl`

### 5.4 圆角 Token

- `radius.sm`
- `radius.md`
- `radius.lg`

### 5.5 字重与字号

- 标题：少而稳
- 正文：优先可读性
- Meta：始终弱于正文

---

## 6. 组件规范

### 6.1 消息卡片

用户消息：

- 不使用强饱和背景
- 采用中性深色 / 浅色同系卡片
- 右对齐即可，不靠高饱和色做身份区分

助手消息：

- 左对齐
- 正文优先
- 辅助信息折叠

### 6.2 Thinking / Working

默认只显示：

- `Thinking…`
- `Working · xxx`
- `Planning…`
- `Completed`

不应默认把每个命令做成独立重卡片。

详细 tool / step / audit：

- 放入 disclosure
- 或放入 debug trace

### 6.3 Review changes

所有修改入口统一归并到：

- `Review changes`

禁止出现多套并行命名：

- `Code actions`
- `Patch actions`
- `Snippet actions`
- `File changes`

这些概念可以存在于内部实现，但对用户只呈现一个语义：

- `Review changes`

### 6.4 Approval

审批卡应具备：

- 清晰风险等级
- 工具名
- 摘要
- Allow / Deny

不展示原始技术细节，除非进入 debug / advanced disclosure。

### 6.5 Debug trace

debug trace：

- 默认隐藏
- 与主回答严格分层
- 命名统一，不混入主状态流

---

## 7. 终端（React + Ink）规范

### 7.1 终端布局原则

- 首屏只保留：
  - 输入区
  - 当前状态
  - 当前任务流
- 长列表必须虚拟化或分页
- 大段 debug 信息不可默认展开

### 7.2 Chalk / ANSI 使用规则

- 颜色必须语义化封装
- 不允许命令式字符串拼接到处写色值
- 统一由 design token -> terminal style mapper 输出

### 7.3 宽字符与换行

- 从设计系统层面定义宽字符兼容策略
- 所有组件必须经过中英文混排测试

---

## 8. IDE / Webview 规范

### 8.1 顶部区域

- 只保留必要标识
- 调试信息默认不常驻
- 项目名与当前模式应弱提示化

### 8.2 Composer

目标：

- 像产品输入器，不像控制台面板

应保留：

- 模式
- 模型
- 发送 / 停止
- 轻量 context 提示

应弱化或移入设置：

- 高级权限
- 详细 reasoning 预设
- debug 控件

### 8.3 历史区

- 历史是任务恢复入口，不只是聊天记录
- 要支持工作区隔离、分组、搜索、固定

---

## 9. 文案规范

### 9.1 状态词统一

统一使用：

- Thinking
- Working
- Planning
- Waiting approval
- Review changes
- Completed
- Cancelled
- Failed

避免：

- 同一件事在不同地方叫不同名字

### 9.2 风格语气

- 工程化
- 简洁
- 不夸张
- 不人格化过度
- 默认可翻译

---

## 10. 交付要求

任何新 UI 功能在进入实现前，必须先回答：

1. 它属于哪一层信息？
2. 它默认显示还是折叠？
3. 它是否复用了现有语义？
4. 它是否破坏了 CLI / IDE / Web 的一致性？
5. 它是否需要 debug 才可见？

---

## 11. 当前阶段建议

V1 开始前，建议再补三份配套文件：

- `V1/docs/event-protocol.v1.zh-CN.md`
- `V1/docs/task-state.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`

这样设计系统、事件协议、状态机、权限语义会形成一套完整的 V1 基础规范。

---

## 12. 组件级规范补充

### 12.1 顶部身份栏

顶部栏必须回答且只能回答三件事：

- 我当前在哪个项目里
- 我当前处于什么模式
- 是否存在需要用户立即关注的状态

禁止承载：

- 大量调试字段
- 原始路径长串
- 一次性维护工具入口堆叠

### 12.2 Composer 规范

Composer 必须是一体化输入器，而不是工具面板。

默认可见：

- 输入区
- 模式
- 模型
- 发送 / 停止
- 轻量 context 提示

默认隐藏到二级层：

- 详细权限配置
- reasoning 级别
- debug 开关
- 维护 / 管理操作

### 12.3 Task Strip

Task strip 是主状态条，不是日志列表。

只能承担：

- 当前任务状态
- 当前动作摘要
- 时间信息

不应承担：

- 原始工具事件枚举
- 多层并列卡片
- 审计信息

### 12.4 Review Changes

Review changes 是 V1 唯一允许对外暴露的修改入口语义。

所有以下内容都应统一映射到它：

- patch
- snippet edit
- file change
- worktree diff
- revert opportunity

内部可以保留不同模型，但对用户只暴露：

- `Review changes`
- `Apply`
- `Revert`
- `Accept all`
- `Reject all`

### 12.5 Approval Card

审批卡必须具备以下固定区块：

- 风险级别
- 动作描述
- 影响范围
- Allow / Deny
- `Why am I seeing this?` 说明入口

高级详情进入 disclosure，不默认展开。

---

## 13. 终端与 IDE 的同构约束

### 13.1 同构的定义

同构不意味着视觉完全一样，而意味着：

- 状态词一致
- 修改入口一致
- 审批语义一致
- 历史恢复心智一致
- debug 信息层级一致

### 13.2 终端可比 IDE 更克制

终端不应该为了“对齐 Web”而变复杂。

允许差异：

- 终端使用更少的装饰和边框
- 终端使用更强的键盘优先设计
- 终端 disclosure 比 Web 更轻

不允许差异：

- 同一状态词换名字
- 同一修改流用两套语义
- 一个入口可以回滚，另一个入口只能删除

---

## 14. 动效与反馈规则

### 14.1 动效原则

- 为状态变化服务
- 为注意力转移服务
- 不为“像 AI 产品”服务

### 14.2 允许的动效

- Thinking / Working 的轻量脉冲
- Task 完成态切换
- Review disclosure 展开/收起
- Approval 决策后的状态反馈

### 14.3 禁止的动效

- 大面积持续闪烁
- 发光边框作为默认状态
- 无意义的骨架屏泛滥
- 多个区域同时竞争注意力

---

## 15. 文案与命名白名单

### 15.1 推荐命名

- `Review changes`
- `Waiting approval`
- `Working`
- `Planning`
- `Completed`
- `Failed`
- `Cancelled`
- `Debug trace`

### 15.2 禁止并行命名

以下同义词禁止长期并存：

- `Code actions` / `Patch actions` / `Snippet actions`
- `Thinking trace` / `Tool trace` / `Raw log`
- `Apply to editor` / `Insert code` / `Patch preview`（若语义实际相同）

必须有一个统一名词，然后在次级层做解释。

---

## 16. 设计验收清单

任何新界面或新组件在合入前，至少要通过以下检查：

1. 是否遵守了四层信息层级模型？
2. 是否复用了已有状态词和动作词？
3. 是否把调试信息留在 debug/disclosure，而不是主流中？
4. 是否与终端 / IDE / Web 的既有语义一致？
5. 是否存在多套修改入口并行？
6. 是否会在首次打开时给用户不必要的操作噪音？
7. 是否有明确空状态、错误状态、恢复状态？

如果任一答案是否，则应先修设计，再进入实现。
