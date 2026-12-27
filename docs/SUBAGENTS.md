# 手机上查看子智能体（v1.2.12，DSH 0.4.0-rc.1）

DSH 0.4.0-rc.1 的子智能体是独立子会话：在 DSH 中创建后，主会话可能很快显示为结束（`state.running = false`），但子智能体会话仍在执行。v1.2.11 及以前的桥接只读主会话，并且 `GET /api/sessions` 把 `origin: subagent` 的子会话过滤掉，所以手机完全看不到它们。v1.2.12 将它们聚合到主会话和会话列表上。

## DSH 0.4.0-rc.1 的相关接口

- 子会话是独立 Session：header 有 `origin: 'subagent'`、`parentSession`（父会话 id）、`delegationDepth`；日志首条 `subagent/descriptor` 带 `mode`（`continuable` / `one-shot`）和 `label`（任务标签）
- 新的 Host 服务 `subagents`（`ctx.get('subagents')`）有 `listDescendants(rootSessionId, signal)`：返回所有后代目录行（child）以及诊断行；child 带 `id`、`parentId`、`depth`、`name`、`label`、`path`、`mode`、`hasChildren`、`activity`
- **子会话读取地址变了**：`sessionController.events` 现在必须使用
  `{ kind: 'subagent', parentSessionId, childSessionId, mode }`；用普通 `{ kind: 'session', sessionId: childId }` 会得到 HTTP 409 `session/agent-busy`（message: “subagent Sessions require their durable parent address”）
- 会话摘要 `SessionSummary` 新增了 `parentSessionId`（对子会话）；`running` 对每个子会话分别准确反映当前是否在运行，即使主会话 `running: false`

## 桥接做了什么

### 会话列表汇总

`GET /api/sessions` 仍不把子会话作为独立条目录入手机列表，但对每个可见父会话汇总所有后代：

```
subagentsRunning: 2, subagentsTotal: 3
```

- 从 `controller.list()` 的原始摘要中，把所有 `origin: subagent` 的会话沿 `parentSessionId` 向上聚合到祖先
- 已归档的子会话不计入；默认列表 / `?all=1` 的归档过滤不变
- 失败/空白/子会话的原有隐藏规则不变；`total` 仍是过滤后可见条数

### 主会话详情里的 `subagents`

`GET /api/sessions/:id` 响应新增：

```json
{
  "subagents": [
    {
      "id": "a54d015f-…",
      "parentId": "session-08009998-…",
      "depth": 1,
      "name": "agent-1",
      "label": "实现数据备份恢复 P0",
      "path": "agent-1",
      "mode": "continuable",
      "running": true,
      "hasChildren": false,
      "updatedAt": 1798375316000,
      "activity": { "kind": "tool", "name": "pwsh", "title": "检查数据备份恢复文件" },
      "progress": { "running": true, "step": 411, "entries": [ "…同主会话 activity/progress 结构" ] },
      "preview": "子智能体最新输出摘要"
    }
  ],
  "subagentsTotal": 3,
  "subagentsRunning": 2
}
```

- 根会话用 `subagents.listDescendants(rootSessionId, signal)` 取目录；跳过 `mode: external`（无本地会话）和 diagnostic 行
- 对 `running` 或最近 24 小时更新过的后代最多取 12 个；running 优先、其次按 `updatedAt` 降序
- 每个选中的子会话用 `controller.events({ address: { kind:'subagent', parentSessionId, childSessionId, mode }, maxMessages: 60, turnWindow:{minMessages:20,minTurns:1} }, signal)` 读取最近事件，经与主会话相同的 `normalizeRecords`、`progressFrom`、`activityFrom` 处理：得到子智能体的当前工具、步骤号、耗时/状态、最近工具调用与输出预览、最新可见文字摘要
- `progress.current` 现在也带 `detail`（输入摘要，如命令首行），便于手机显示“正在执行：标题 · 输入”
- 只读、被动：不向子智能体发消息、不改变其模型/权限、不终止它；错误/服务缺失/读取失败都不影响主会话响应（该子智能体行仍显示，`activity/progress` 为空）
- **父子事件联动**：插件 `session/event` 回调从 Session header 的 `parentSession` 记忆父子关系；任何子会话事件在 `notifyChanged(childId, …)` 之后也会 `notifyChanged(parentId, …)`。手机正在看主会话时，子智能体每次工具调用/步骤都会触发主会话刷新；列表页也会刷新

## 手机界面

- 会话列表：若某会话 `subagentsRunning > 0`，出现 `子智能体 N 运行中` 徽章；该会话也纳入“运行中”计数与“运行中”筛选（即使主会话本身已结束）
- 主会话顶部副标题：主会话不 running 但有子智能体 running 时显示 `N 个子智能体正在工作…`，字体状态仍为运行中
- 聊天末尾的「子智能体正在工作」卡片：
  - 有 running 子智能体时默认展开；全部结束则折叠为「子智能体最近任务」
  - 每个子智能体显示：状态图标、任务标签（`label`，没有则 `name/path`）、名称/运行状态/第 N 步/工具调用次数
  - **正在干嘛**：正在运行的工具标题 + 输入摘要（如 `正在执行：检查数据备份恢复文件 · Get-ChildItem backups`）；没有运行中工具时显示「正在思考下一步…」；结束显示最新输出摘要
  - 「最近活动 · N 条工具调用」可展开看该子智能体最近 6 条工具记录（复用主会话的活动条目样式：状态/耗时/输出预览）
- 运行中的轮询条件：主会话 running、主 `progress.running`、或任一子智能体 running 都保持 3.5 秒一次的快速刷新（SSE 不可用连通时 1.8 秒）

## 验证

- `tools/tests/subagents.test.mjs`：**6 subagent visibility checks passed**
  1. 列表把 running 子会话沿父链汇总到可见父会话（含孙会话、已完成子会话；子会话不在默认列表）
  2. 父会话详情返回子会话标签、状态、`activity`、`progress`；验证发给 `controller.events` 的地址是 `{kind:'subagent', parentSessionId, childSessionId, mode}`，孙会话用其直接父会话 id
  3. 一个子会话历史读取失败不会破坏主会话响应
  4. `subagents` 服务失败不影响主会话
  5. 插件代码：子会话事件通知父会话
  6. 手机 JS 接线：列表徽章、聊天头部、`subagentsCardHtml`、轮询条件等
- 真机/实机验证：DSH 0.4.0-rc.1 的只读探针确认，旧接口读取子会话详情返回 409 “subagent Sessions require their durable parent address”，并确认父会话 `state.running=false` 时仍有 `running=true` 的子会话（`a54d015f…`，标签「实现数据备份恢复 P0」）；新桥接加载后需在手机再次验证卡片与刷新（见主 README 验证记录）。

## 限制

- 卡片里是最近活动摘要（每个子智能体最多 60 条消息窗口、最近 6 条工具调用、输出预览 1200 字符），不是完整子会话聊天记录；暂不支持在手机打开子智能体完整历史、继续/中断子智能体或切换其模型
- `external` 子智能体没有本地会话，不显示；corrupt/unavailable 诊断行不显示
- 只读最近 24 小时或仍在运行的后代；更早的已完成子任务不在详情卡片中显示（列表仅汇总 running 数）
- 需要 DSH 0.4.0-rc.1+ 与桥接/手机 App v1.2.12；旧 DSH 没有 `subagents` 服务时返回空数组，主会话正常工作
