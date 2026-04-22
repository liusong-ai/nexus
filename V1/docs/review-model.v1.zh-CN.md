# V1 Review Model 规范

---

## 1. 文档目标

本文件定义 V1 的统一修改审阅模型。

V1 必须对用户只暴露一个主语义：

- `Review changes`

无论修改来自：

- patch
- snippet
- file write
- str replace
- worktree diff

都必须进入同一审阅模型。

---

## 2. 核心原则

### 2.1 修改先审阅，后应用

生成候选修改与正式应用修改必须分离。

### 2.2 用户只看到统一语义

内部可以有不同变更来源，但外部只暴露：

- Review changes
- Apply
- Revert
- Accept all
- Reject all

### 2.3 所有修改都要可追踪

必须能回答：

- 改了什么
- 为什么改
- 是否是新文件
- 能否回滚

---

## 3. ReviewChange 结构

```ts
type ReviewChange = {
  id: string
  kind: 'file_change' | 'patch' | 'snippet'
  path: string
  isNewFile: boolean
  insertions: number
  deletions: number
  diff?: string
  source: 'tool' | 'agent' | 'manual-import'
}
```

---

## 4. ReviewGroup

一个任务可能产生多个修改，应归并成：

```ts
type ReviewGroup = {
  reviewId: string
  taskId: string
  items: ReviewChange[]
  summary: {
    filesChanged: number
    insertions: number
    deletions: number
  }
}
```

---

## 5. 主要动作

支持：

- preview
- apply one
- revert one
- accept all
- reject all

---

## 6. 回滚规则

### 6.1 已存在文件

恢复到 snapshot/base revision。

### 6.2 新文件

应删除，而不是执行旧文件 checkout。

---

## 7. UI 语义

主视图中：

- 只显示 `Review changes`
- 明细通过 disclosure / panel 展开

禁止并行出现：

- Code actions
- Patch actions
- Snippet actions

---

## 8. 与权限模型关系

生成 review item 不等于自动应用。

apply / revert 仍然可以进入权限流程，具体由权限策略决定。

---

## 9. 测试要求

至少覆盖：

1. new file revert
2. existing file revert
3. accept all
4. reject all
5. diff preview
6. multi-file review summary

---

## 10. 与其他文档关系

配套文档：

- `V1/docs/tool-system.v1.zh-CN.md`
- `V1/docs/permission-model.v1.zh-CN.md`
- `V1/docs/event-protocol.v1.zh-CN.md`
