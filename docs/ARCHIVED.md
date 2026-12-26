# 手机不显示已归档会话（v1.2.9）

v1.2.9 起，在 DSH 中已归档的会话不会出现在 DSH Pocket 的会话列表里（包括工作区分组内的计数）。取消归档后会重新出现。

## 数据来源与过滤

DSH 的 `sessionController.list()` 返回所有可见会话摘要，本身不带归档状态；权威的归档集合来自 Host 服务 `workspaceRegistry.archivedSessionIds`（sync getter，见 DSH `dsh-workspace/src/index.ts`）。

- 桥接构造时可选取得 `ctx.get('workspaceRegistry')`；每次 `GET /api/sessions` 读取当前归档 id 集合
- `archivedSessionIds` 中的 `sessionId` 会从手机列表过滤掉，**即使带 `?all=1` 也不返回**
- 原来的 `blank` / `subagent` 过滤仍保留（只在默认列表隐藏，`all=1` 时会显示）
- 响应里的 `total` 现在是过滤后的可见条数（不再包含已归档/默认被隐藏的条数）
- 如果没有 `workspaceRegistry`（旧 DSH 或无该服务）则视为无归档，列表照旧

## 实时刷新

插件在 Host 端监听 DSH 的归档事件并广播给已配对手机：

- `workspace/session-archived`（归档写入后） → `notifyChanged('*', 'sessions-archived')`
- `workspace/session-unarchiving`（取消归档写回前） → `notifyChanged('*', 'sessions-unarchiving')`

手机收到 `changed` 后，即使当前正在某个会话里，也会立即重新请求 `/api/sessions`。此外列表页原有 12–14 秒的轮询/手动刷新仍会兜底。

## 范围

- 只从**手机会话列表**隐藏；已经打开的会话详情、历史消息与其它接口不受影响，直接指定 session id 的请求仍可读取
- 不会修改 DSH 的归档数据，也不会自动取消归档
- 归档/取消归档是在电脑 DSH 端操作；手机端暂不提供归档按钮
- 需要电脑端桥接与手机 App **v1.2.9**（DSH 完全退出重开；旧桥接仍会显示已归档会话）

## 验证

- `tools/tests/bridge.test.mjs`：**20 checks passed**
  - 新增归档样例 `archived-1`、模拟 `workspaceRegistry.archivedSessionIds`
  - 默认列表隐藏归档/空白/子代理；`?all=1` 仍隐藏归档，`total` 为过滤后数量
  - 归档集合变化后列表立即变化；取消归档后恢复显示；`total` 同步变化
- 其余单元/静态测试（files/uploads/approvals/questions/activity/quota/models/pairing/对比度）回归通过
