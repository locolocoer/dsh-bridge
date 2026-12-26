# 在手机上回答 DSH 的提问（ask_user_question）

v1.2.6 起，DSH 通过 `ask_user_question` 工具发出的提问可以显示在 DSH Pocket 当前会话的输入框上方，并在手机上选择选项或填写文字后提交给 DSH。

## 界面与操作

- 会话中收到提问时，输入框上方出现一张「DSH 想问你」卡片（位于审批卡片之前）
- 每个问题显示：可选表头、问题正文、可选详情（`detail`）
- 单选题：圆形单选标记，回传给 DSH 的 `selected` 是该选项的 label；再点一次可取消选择
- 多选题（`multiSelect: true`）：方形勾选标记，可同时选择多个选项
- 「其他回答」文字输入：
  - 单选题填写文字后，提交时该题的 `selected` 为空、`custom` 为输入文字（按 DSH 约定，custom 会替代选项）
  - 多选题填写文字后，`selected` 保留已选选项，并附带 `custom`（多选补充）
  - 没有选项的提问只显示文字输入
- 一个批次可以包含多个问题；全部在卡片内按顺序显示，点「提交回答」一次性返回所有题目的回答
- 未选择也未填写的问题会以 `{ id, selected: [] }` 提交，表示跳过该题（仍满足 DSH 的逐题回答格式）
- 同一会话还有其它提问时显示“这个会话还有 N 个提问等待回答”，一次处理最早的一个批次；全部处理完后卡片消失
- 如果当时在会话列表页，顶部会出现「有 N 个提问等待回答」入口，点开后进入对应会话并显示卡片

卡片底部提示：“这条提问来自你在手机上发送的消息，只会在手机显示。”

## 与 DSH 的问答链路

DSH 的 `ask_user_question` 工具调用 `ctx.userQuestions.ask({ questions, agent, signal })`。服务在 `user-questions/request` waterfall 上请求回答，answer 的形态是：

```json
{
  "answers": [
    { "id": "q1", "selected": ["工作区内修改"] },
    { "id": "q2", "selected": ["日志", "截图"], "custom": "只要错误日志" },
    { "id": "q3", "selected": [], "custom": "其他回答" }
  ]
}
```

桥接在 Host 端 `prepend: true` 注册 `user-questions/request` 应答者（`@deepseek-ai/dsh-user-questions` 的服务已由 `cordis_inspect` 确认当前版本可用）：

1. 从事件中取 `request.questions`、`request.agent`、`request.signal`
2. 只处理普通提问；任何带 `intent`（如 `plan-review`、`approval` 专用呈现）的提问、子代理 `origin: subagent` 的提问直接 `next()` 交回原有桌面链路
3. 清理要显示的字段后建立手机待答记录并广播 `questions` SSE 快照
4. 手机提交答案时逐项校验并返回 `{ answers }` 给 DSH；被 DSH 用于 `ask_user_question` 工具的返回值，模型随即继续执行

v1.2.7 起与审批相同的**按消息来源路由**（没有 20 秒宽限、没有跨设备转交）：

- **手机 DSH Pocket 发送的消息** → 该回合的提问只显示在手机卡片上；桥接**不调用 `next()`**，所以桌面不会收到也不会残留提问面板。手机断线时提问留在待答队列，重连后会重新显示
- **电脑 DSH 本地发送的消息** → 该回合的提问直接 `next()` 走原桌面回答链路，只在电脑显示，**不会进入手机待答队列**
- 来源判断：桥接发送手机消息时给 DSH `requestId` 加 `dshpocket-` 前缀；通过 `session/event` 跟踪 `turn/start`、`user/message`（`source.rpcId` 前缀 → `source.kind` 为 user/retry）与 `turn/end`，得到该会话当前回合来源。只有来源为手机时才进入 `publicQuestions`
- 桌面 `NO_PROVIDER`（没有可用桌面答案器）时，本地提问就是按原桌面路径失败，不回退手机
- 手机来源的提问一直等到手机提交答案、请求 signal abort 或桥接关闭；提交答案后正常返回 DSH
- 工具执行被取消（`request.signal` abort）时，手机上的待答记录清除，并向 DSH 返回取消/拒绝；桥接关闭时所有待答以错误结束
- 只有阻塞式 `ask_user_question` 工具调用进入本桥接的手机答题；DSH 的 timed ask `pending/continued` 类 Remote `answer` 流程未接入

## 桥接 API

均需要配对设备的 Bearer 令牌。

### `GET /api/questions`

```json
{
  "questions": [
    {
      "id": "batch-uuid",
      "sessionId": "session-…",
      "questions": [
        {
          "id": "q1",
          "header": "范围",
          "question": "要使用哪个权限模式？",
          "detail": "可选的长说明",
          "options": [
            { "label": "工作区内修改", "description": "只改工作区" },
            { "label": "完全权限" }
          ]
        },
        { "id": "q2", "question": "需要哪些附加选项？", "multiSelect": true, "options": [ { "label": "日志" } ] }
      ],
      "createdAt": 1798188000000
    }
  ],
  "generatedAt": 1798188000001
}
```

`publicQuestions` 不返回 `agent`、`signal` 或其它内部字段；问题/选项/说明都有长度与条数上限。

### `POST /api/questions/:id/answer`

请求体 `{ "answers": [ { "id": "…", "selected": ["…"], "custom": "可选" }, … ] }`

- 每个问题恰好一条回答、id 不重复且属于该批次
- `selected` 里的每个 label 必须是该题 `options` 中的 label；单选题最多一个
- 单选题 `custom` 非空时，服务端归一化为 `selected: []` + `custom`；多选题保留 selected 并附加 custom
- 成功返回 `{ ok: true, question: { id, sessionId, outcome: "answered" } }`
- 无效回答：400 `bad_question_answer`，提问仍保持待答，可修改后重试
- 已作答、已转交电脑端或已取消：404 `question_not_pending`，手机提示“这个提问已转到电脑端或已经结束”

`questions` SSE 在连接建立时（hello 后）及每次新增/作答/转交/结束时广播完整待答快照；客户端以低频轮询兜底。

## 安全边界

- 只接受已配对设备的 Bearer 令牌
- 手机只能回答桥接中真实待答且尚未转交的提问；无法伪造不属于当前提问的答案
- 提问内容只做展示/回答字段的抽取与限长，不向手机发送工具内部对象或取消信号
- 答完后仍由 DSH 原生 `ask_user_question` 工具校验返回的 JSON 并记录到会话
- 手机答案不会绕过权限/审批；提问与审批是两条独立事件流

## 限制与生效条件

- 需要电脑端桥接 **v1.2.7** 与手机 App **v1.2.7**：DSH 必须完全退出再重开，才会加载 `requestId` 来源标记、回合来源追踪与按来源路由的 `user-questions/request` 监听；旧桥接没有 `/api/questions` 或在手机/桌面之间按旧的超时规则处理
- 只处理 `ask_user_question` 工具的普通提问；带 `intent` 的专用交互和子代理提问仍只在桌面处理
- 不处理 DSH timed ask 的 `pending`/`continued` 远程回答（`userQuestions.answer`）；未接入 `user-questions` 的长期 inbox
- 手机只提交答案，不实现桌面 UI 的“跳过整批”语义区别；空 `selected` 且无 `custom` 的题目等价于跳过该题
- 来源未知（例如桥接在一次回合中途被重新加载）时按本地处理，提问只在桌面显示，不会误发到手机

## 验证

- `node tools/tests/questions.test.mjs`：**8 user-question checks passed**
  - 端点鉴权与 `features.questions`
  - 手机来源回合回答单选 + 多选，`next()`/桌面应答者调用次数为 0，回答完待答清除、重复提交 404
  - 单选 custom 覆盖选项、多选 custom 补充选项、非法 label 返回 400 且提问保持待答
  - 缺少回答、单选题多选、额外重复 id 返回 400，提问仍可正常作答
  - 手机来源回合等待超过旧宽限时间仍保留在手机，不调用桌面应答者
  - 本地来源回合直接走桌面、手机待答列表始终为空；本地 `NO_PROVIDER` 不回退手机
  - abort、子代理与带 `intent` 的提问被正确拒绝/交回，不泄漏待答记录
- v1.2.6 真机已确认手机单选（9.2 秒）与多选（7.7 秒）卡片可在手机上选择并返回 DSH；v1.2.7 的来源路由仍需桌面/手机各发一条消息验证一次。
- 本轮环境 DSH 沙箱阻止 Node 启动 Edge，未运行浏览器自动化；提问卡片的本地与手机来源分流由后端 8 项集成测试覆盖。
