# 手机上的实时执行进度（v1.2.8）

v1.2.7 及以前，手机在助手运行期间只有一行「DSH 正在思考…」或「正在运行工具 · pwsh」，不知道具体在做什么、做到哪一步、是否失败、输出了什么。v1.2.8 在会话末尾加入可展开的**执行进度 / 本轮处理记录**卡片，数据来自 DSH 原生 `session/event` 中的 `tool/call`、`tool/result`、`turn/start`、`step/start` 等事件。

## 手机上显示什么

正在运行时，卡片默认展开并贴在聊天末尾（最后一条消息之后）：

- 标题「**DSH 正在执行**」，摘要显示 `第 N 步 · M 次工具 · 用时 xx 秒`
- 每个工具调用一行或多行：
  - 状态图标：转圈（运行中）、对勾（已完成）、叉号（失败）
  - **语义化标题**：优先使用工具调用参数里的 `description`；否则按工具生成，例如 `读取 package.json`、`修改 2 个文件`、`搜索 “needle”`、`打开 github.com`、`向你提问 · 范围`
  - 工具名与输入摘要：`pwsh · 命令首行（共 N 行）`、`read · 完整路径`、`grep · 路径 · 类型`、`apply_patch · app.js、notes.md · +3 −1 行`
  - 运行耗时（例如 `2.0 秒`），失败显示「失败」，运行中显示「运行中」
  - 有文本输出时，先显示首行摘要（错误首行用红色），下方「查看输出 · N 行」可展开预览（最多 1200 字符，超出显示「已截断」）
- 当前没有正在运行的工具时，底部显示「模型正在思考下一步…」

回合结束后卡片保留为折叠的「**本轮处理记录**」摘要（如 `第 12 步 · 13 次工具 · 用时 2 分 08 秒`），点开可以回看这一轮所有工具调用的标题、输入摘要、耗时与输出预览。

列表/头部的运行状态也改用了当前工具标题：例如原来只显示「正在使用 pwsh…」，现在显示「正在使用 检查项目文件…」。

### 不显示什么

- **不显示模型隐藏推理正文**（`assistant/message` 里的 `reasoning` 块仍只在 Host 端，不上手机）；只显示「正在思考下一步」这类状态
- 不显示图片/二进制工具结果（只取 `text` 块）
- 不展示完整超长输出、完整补丁内容或工具参数里的敏感值

## 后端数据

`plugin/src/normalize.js` 新增工具进度整理：

- 解析当前/最后一个 `turn/start` 后的 `step/start`、`tool/call`、`tool/result`、`turn/end`（以及 `assistant/message` 的步骤号）
- 每个 `tool/call` 生成 entry：`id`（callId）、`name`、`title`、`detail`、`status: running`、`startedAt`、`step`、`seq`
- 对应 `tool/result` 更新：`status: done | error`、`finishedAt`、`durationMs`、`output: { preview, chars, lines, truncated }`
- 只保留**最新回合**，最多保留最新 **40** 个工具调用；更早的调用只计数并显示「更早的 N 个工具调用未显示」
- 工具输出预览最多 1200 字符（去 ANSI 转义，保留换行），标题最长 160、输入摘要最长 320 字符
- 常见凭据已脱敏：`sk-…`、`ghp_/gho_/…`、`github_pat_…`、`AKIA…`、`Bearer …` 会替换成 `[已隐藏]`；参数 key 含 token/secret/password/apiKey/authorization/cookie/credential/privateKey 时只显示 `[已隐藏]`；不保证覆盖所有可能的敏感文本，原始工具参数/完整输出仍只保存在本机 DSH 会话日志

`normalizeRecords()` 返回新增 `progress` 原始模型；`progressFrom(state, normalized)` 返回给手机的视图：

```json
{
  "running": true,
  "turn": 32,
  "step": 4,
  "startedAt": 1798279300000,
  "updatedAt": 1798279312000,
  "endedAt": null,
  "elapsedMs": 12000,
  "totalToolCalls": 13,
  "omittedEarlier": 0,
  "phase": "tool",
  "current": { "id": "call_…", "name": "pwsh", "title": "读取会话数据", "step": 4, "startedAt": 1798279311000 },
  "entries": [
    {
      "id": "call_…",
      "name": "pwsh",
      "title": "检查项目文件",
      "detail": "Get-ChildItem · 共 2 行",
      "status": "done",
      "startedAt": 1798279301000,
      "finishedAt": 1798279303000,
      "durationMs": 2000,
      "step": 1,
      "seq": 11572,
      "output": { "preview": "file A\nfile B", "chars": 13, "lines": 2, "truncated": false }
    }
  ]
}
```

`GET /api/sessions/:id` 响应新增同字段 `progress`（旧客户端忽略即可）。`activity` 仍保留 `{kind, name, title?}` 兼容；`chatSignature` 纳入 `progress`，SSE 的 `session/event`/`changed` 通知会让手机很快重新拉取详情（桥接约 220ms 防抖 + 手机约 160ms 防抖）；运行中手机仍每 3.5 秒轮询兜底。加载更早消息时客户端保留当前 `progress`/`activity`，不会被旧页覆盖。

## 验证

- `node tools/tests/activity.test.mjs`：**6 activity/progress checks passed**
  - 语义标题/详情/耗时/输出预览、ANSI 清除、`sk-` 脱敏、隐藏推理不泄漏
  - `apply_patch` 按文件列表和 `+N −M 行` 摘要，不泄漏补丁正文；未知工具参数敏感 key 隐藏
  - 失败工具标 `error`、超长输出截断并记录 `chars/lines/truncated`，图片块忽略
  - 新回合重置进度、只保留最新回合
  - 45 次工具调用只保留最新 40 个，`omittedEarlier=5`、`totalToolCalls=45`
  - 工具完成后的 `activityFrom` 回到 `thinking`
- `node tools/tests/bridge.test.mjs`：**19 checks passed**（会话详情现在包含 `progress`，测试断言标题/状态/耗时/输出预览；仍然不含隐藏推理与 system-reminder）；此前所有单元/静态测试继续通过。
- 本轮沙箱仍未运行 Edge 手机视口自动化；进度卡片的 HTML/CSS 已实现，但需要用户更新重启后在真实手机上看一次（尤其是运行时展开、完成后的折叠记录、输出预览展开）。

## 生效条件

- 需要电脑端桥接 **v1.2.8** 与手机 App **v1.2.8**：DSH 完全退出再重开；手机安装新包。旧桥接不返回 `progress`，手机自动回退原来的「正在思考 / 运行工具」提示
- 进度只反映 DSH 会话事件，不代表工具内部更细的进度（例如长时间 `pwsh` 命令执行中的中间行要等它结束才有 `tool/result`）；在此期间手机显示该工具的 `运行中` 状态与已等待时间摘要
