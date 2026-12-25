# 在手机上切换模型与推理等级

v1.2.3 起，DSH Pocket 的对话输入区新增**模型胶囊**与**推理胶囊**，可以像 DSH 桌面端一样为当前会话选择模型和推理强度。

## 界面与用法

![输入框上方的模型与推理胶囊](screenshots/24-composer-model-row.png)

打开会话后，输入框上方多出一行：

- **模型胶囊**：显示当前模型名称；未选择或目录不可用时显示“选择模型”
- **推理胶囊**：只有当前模型在 DSH 适配器中公布了推理等级时才显示，文字如“推理 · 中”；没有推理元数据的模型不显示该按钮

点模型胶囊打开**切换模型**面板：

![切换模型面板](screenshots/25-model-picker.png)

- 模型按提供方分组（如 DeepSeek 账号、DeepSeek API），显示模型名称与 DSH 提供的说明
- 当前模型带勾选标记
- 点选任一模型后发送选择并关闭面板；新模型从**下一次请求**开始生效，运行中的步骤保留其启动时的模型
- 选择模型时不带推理等级，由 DSH 应用该模型的**默认推理等级**（与桌面端 `/model` 的行为一致）

点推理胶囊打开**推理等级**面板：

![推理等级面板](screenshots/26-reasoning-picker.png)

- 只列出**当前模型**的 DSH 适配器公布的推理等级（例如高、最高）及说明
- 当前等级带勾选标记
- 点选后对当前会话生效，同样从下一次请求开始；运行中的步骤不受影响
- 不能任意输入等级，只接受 DSH 目录里该模型公布的 ID

## 生效范围与行为

- 切换使用 DSH 官方 Host 接口：`sessionController.selectModel(request)`
- `selectModel` 会把选择写入当前会话，并在后台把它保存为 DSH 的**默认模型/默认推理等级**（这是 DSH 自身行为，桌面端选择时也一样）
- 选择只针对当前已有会话；新建会话仍使用 DSH 保存的默认选择
- 运行中的步骤保留开始时的模型与推理强度
- 切换模型路由可能使提供方侧后续请求的缓存复用减少或失效（与 DSH 桌面端相同）
- 当前保存的选择如果已不在可用目录中，模型胶囊显示“选择模型”，推理胶囊隐藏；重新选择可用模型即可
- 某个提供方目录查询失败时，其余可用提供方仍显示，底部提示“部分提供方暂时不可用”；具体错误由 DSH 记录
- 选择失败时选择面板保持打开并显示错误；会话原有选择不变

## 桥接 API

### `GET /api/models`

需要 Bearer 配对令牌；返回精简后的 DSH 模型目录：

```json
{
  "catalog": {
    "default": { "provider": "…", "model": "…", "reasoningEffort": "…" },
    "groups": [
      {
        "id": "…", "name": "DeepSeek 账号",
        "models": [
          {
            "id": "…", "name": "…", "description": "…",
            "reasoning": {
              "efforts": [{ "id": "high", "name": "高", "description": "…" }],
              "defaultEffort": "high"
            }
          }
        ]
      }
    ],
    "failures": [{ "id": "…", "name": "…", "message": "…" }]
  },
  "fetchedAt": 1798188000000
}
```

只转发展示/选择所需的字段：提供方与模型 ID、名称、说明、推理等级 ID/名称/说明、默认值、提供方失败名称与消息。模型角标、提供方配置和任何凭证都不转发；字符串、条目数量均有限幅。

### `POST /api/sessions/:sessionId/model`

请求体：

```json
{ "provider": "…", "model": "…", "reasoningEffort": "可选" }
```

不带 `reasoningEffort` 时使用所选模型在 DSH 中的默认推理等级。桥接先重新读取目录并校验：提供方/模型必须当前可用；`reasoningEffort` 必须是该模型公布的 ID。通过后调用当前会话的 `sessionController.selectModel({sessionId, provider, model, reasoningEffort?})`。

成功返回：

```json
{ "ok": true, "sessionId": "…", "selected": { "provider": "…", "model": "…", "reasoningEffort": "…" } }
```

常见错误：

| HTTP | `error` | 含义 |
|---|---|---|
| 400 | `bad_model_selection` | 缺少/非法提供方或模型 |
| 400 | `bad_reasoning_effort` | 推理等级字段类型/长度非法 |
| 400 | `model_not_available` | 目录里没有该提供方/模型 |
| 400 | `reasoning_effort_unavailable` | 该模型未公布这个推理等级 |
| 405 | `method_not_allowed` | 方法不对 |
| 503 | `model_catalog_unavailable` / `model_switch_unavailable` | DSH 模型服务或会话控制能力不可用 |
| 4xx/5xx | DSH `session/model-unavailable` 等 | DSH 拒绝选择（例如凭据或模型不可用）；消息取自 DSH |

任一模型/推理等级切换都需要配对 Bearer 令牌；公网监听仍不暴露管理路由。切换不涉及读取或修改 DSH 配置/凭证文件，只调用 DSH 自己的会话选择接口。

## DSH 数据来源

桥接在 Host 侧使用 DSH 安装的服务（`cordis_inspect` 已确认当前运行的接口）：

1. `ctx.get('modelController').catalog()`：`dsh-api-settings-controller` 的 `ModelController`，返回：
   - `default`：部署默认的 `{provider, model, reasoningEffort?}`
   - `groups`：`{id, name, models: [{id, name, description?, reasoning?: {efforts: [{id,name,description?}], defaultEffort?}}]}`（以及角标等只展示字段，本桥接不转发角标）
   - `failures`：目录查询失败的提供方 `{id, name, message}`
2. `ctx.sessionController.selectModel({sessionId, provider, model, reasoningEffort?})`：写入会话的 `model/selection`，返回 `{ selected }`；后台保存默认选择

当前选择的来源：

- 会话的 `modelSelection` 投影（在会话摘要的 `projections.values.modelSelection` 里，桥接摘要字段 `session.modelSelection`）：`{ lastUsed, next }`，wire 的 `next` 已包含 pending 选择；界面取 `next || lastUsed`
- 若两者都为空，则回退到 `catalog.default`

桥接只向手机暴露清理后的 `next/lastUsed`（提供方、模型、可选推理等级 ID），不转发投影的其他数据。

## 版本与限制

- 需要手机前端与电脑端桥接 **v1.2.3**：电脑端 DSH 必须完全退出并重新打开，加载新增的 `/api/models` 与 `/api/sessions/:id/model`；旧桥接（≤1.2.2）下手机不会显示模型/推理胶囊，也不会请求新接口
- 需要 DSH 的 `modelController` 与 `sessionController` 服务可用；否则返回 503 或提示不可用
- 模型目录与可选推理等级完全取决于当前 DSH 配置的提供方、登录/API Key 状态与适配器元数据；本功能不会自行创造模型或任意推理强度
- 不提供“设置默认模型”“修改适配器/API Key”“新建会话时指定模型”的界面；默认值变化来自 DSH `selectModel` 的后台保存行为
- 子代理的模型选择不在本功能范围；手机端只切换普通会话
- 金额/额度功能独立，不在此接口中

## 测试

- `node tools/tests/models.test.mjs`（7 项）：配对/特性/方法与 405、目录分组/推理元数据/默认值/失败项/无额外字段、模型切换调用、推理等级切换调用、未知模型与不支持等级的 400、缺少模型服务 503、会话摘要 `modelSelection` 脱敏与 `next/lastUsed`
- `node tools/model-flow.mjs`（隔离测试桥接 + 模拟 `modelController` / `sessionController.selectModel` + 手机视口 Edge）：
  - 模型/推理胶囊均 44×44、同一行、带当前值和无障碍标签
  - 模型面板按提供方分组、显示说明、标出当前模型、行高足够
  - 选模型只提交提供方/模型，不带推理等级（由 DSH 应用新模型默认等级）
  - 选模型后推理胶囊更新为新模型默认等级；推理面板只列出该模型的等级并标注当前项
  - 选推理等级提交同一模型路由 + 精确等级 ID
  - 刷新会话后选择保持；无 JS/控制台错误
  - 生成截图 `24-composer-model-row.png`、`25-model-picker.png`、`26-reasoning-picker.png`
