# 手机端调整会话权限模式与处理审批

v1.2.0 起，手机不仅能在 DSH 权限模式下运行当前会话，还可以直接回答 DSH 的**一次性权限审批请求**。

> v1.2.1：当会话正在回复、同时显示“排队发送/立即插话”时，权限胶囊、发送方式按钮与提示文字固定在同一行，不再上下错开；提示文案缩短为“回复运行中”，窄屏下自动省略提示文字。

## 权限模式

对话输入框上方新增一个权限模式胶囊（如「工作区内修改」）。点开后选择当前会话的权限：

| 模式 | DSH preset | 含义 |
|---|---|---|
| 仅可查看 | `read-only` | 只读查看；不能修改文件，也不能执行需要写权限的命令 |
| 工作区内修改 | `workspace-write` | 可以修改工作区内的文件；需要更高权限的操作会请求审批 |
| 完全权限 | `danger-full-access` | 减少确认步骤，可直接执行敏感操作、修改文件或运行外部命令 |

如果当前 DSH 配置了实验性的 `auto`（自动审查），它也会出现在列表里，并带「实验」标记。

- 列表来自 DSH 官方 `permissionPresets.catalog()`；当前值来自会话的 `permissions` 投影（`{currentValue}`）。
- 切换通过 DSH 官方 `permissionPresets.set({sessionId, preset})` 完成，写入的是 DSH 自己的 `permission/preset`、沙箱模式与审批策略事件；不是手机端自行模拟的权限状态。
- **只影响当前会话**，不修改其它会话，也不修改 DSH 设置里的“新会话默认权限”。
- **完全权限需要显式确认**：手机弹出风险说明，必须勾选“我已了解风险，并愿意继续”后按钮才可用；桥接端也要求请求带 `acknowledge: true`，否则返回 400。`auto` 同样适用确认流程。
- 服务端版本低于 1.2.0（例如 DSH 尚未重启）时，手机端不会显示权限按钮，也不会请求新接口，避免产生 404 噪声。

### 接口

- `GET /api/permissions?sessionId=…` → `{ catalog, currentValue, sessionId }`（需要 Bearer）
- `POST /api/sessions/:id/permission`，body `{ preset, acknowledge? }` → `{ ok, currentValue }`（需要 Bearer）

## 手机审批

当 DSH 的工具操作需要你批准时，手机会显示一张审批卡片（输入框上方，滚动会话时仍然可见）：

- 工具名、本地化原因（`displayReason` 的 `zh-CN`/`zh`，没有时用 `reason`）
- **拒绝**（`rejected`）与 **允许一次**（`allowed-once`）两个 44×44 按钮
- 同一会话多个待审批请求会排队显示（先到先处理，并给出剩余数量）
- 在会话列表页时，待审批会在顶部显示入口；点击后打开对应会话并显示审批卡片

这个功能实现为 DSH `approval/request` waterfall 的一个 **Host 端应答者**（`prepend: true`，先于 Remote 转发器），并立即 `next()` 把请求继续交给原来的桌面 UI / 其它应答者：

- **手机和桌面都能答**：任一方先给出结果就采用；桌面先答时手机卡片自动消失
- 如果桌面端没有应答者（例如远程/无人值守），请求会保持等待手机，直到手机作答或工具取消
- 手机关闭/断线也没关系：待审批保留在桥接内存中；重连后 `/api/approvals` 与 SSE `approvals` 快照会重新展示
- 工具取消（request signal abort）时返回 `cancelled` 并清除手机端卡片；桥接关闭时未决请求以 `unavailable` 失败关闭
- `approval/asked` / `approval/decided` 审计事件与一次性语义仍由 DSH `user-approval` 服务写入和保证
- **只有一次性授权**，没有“始终允许”；每次审批仅对当次请求有效
- 子代理（`origin: 'subagent'`）的审批不进入手机，继续走原桌面链路

### 接口

- `GET /api/approvals` → `{ approvals: [{ id, sessionId, toolName, callId, reason, displayReason, createdAt }] }`（需要 Bearer）
- `POST /api/approvals/:id/decision`，body `{ decision: 'allow' | 'reject' }` → `{ ok, approval: { id, sessionId, outcome } }`（需要 Bearer）
- SSE 事件 `approvals` 在连接建立时与每次请求创建/结束时推送完整待审批快照；客户端同时以低频轮询兜底
- 同一审批只接受一次决定；决定后再提交返回 404 `approval_not_pending`

## 安全边界

- 所有 HTTP 接口都要求已配对设备的 Bearer 令牌；不向未认证的请求暴露待审批列表
- 审批列表只含 `toolName`、可选原因与调用 ID，不发送 Agent 对象、取消信号或工具参数
- 手机端只能对桥接中**真实存在且未结束**的审批 id 作答；不能伪造 `allowed-once`
- 权限切换与审批决定都有可能改变电脑上的执行范围，请只在你信任的设备上配对手机
- 待审批只存在于桥接进程内存；桥接/DSH 重启后不会恢复待审批（工具调用本身也会按自己的取消路径结束）
- 手机端是额外的可及入口，不改变 DSH 的审批策略：`never` 策略仍由 DSH 在分发审批前确定性拒绝，不会发送到手机

## 生效条件

- 需要 v1.2.0 的桥接后端与 DSH 新增的 `approval/request` 监听；**DSH 桌面端必须完全退出后重新打开**，旧进程不会加载这些代码。
- 手机 App 建议同步安装 v1.2.0（旧壳内置旧前端，没有权限胶囊/审批卡片）；DSH 重启后 App 通过 SSE `hello` 读取桥接版本，版本 < 1.2.0 时隐藏新控件。
- 界面、权限模式列表和审批按钮已在隔离测试桥接 + 手机视口 Edge 中做端到端验证；没有在实体 Android/iPhone 上对真实 DSH 审批弹窗做真机实测。

## 测试

- `node tools/tests/approvals.test.mjs`（7 项）：权限 catalog/当前值、只读切换、完全权限确认、未知 preset、审批列表/令牌、允许/拒绝、桌面先答、桌面不可用时回退手机、取消与子代理不泄漏。
- `node tools/permission-flow.mjs`（隔离测试桥接 + 手机视口 Edge）：权限胶囊 44×44、三种模式、当前模式标记、完全权限风险确认、手机允许/拒绝审批、桌面先答时卡片消失、列表页待审批入口；无 JS/控制台错误。
- 既有上传/文件/HIG 回归见主 README；新增界面按钮同样满足 44×44 与可访问名称。
