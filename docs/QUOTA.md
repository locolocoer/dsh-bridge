# 在设置里查看 DeepSeek 账号额度

v1.2.2 起，DSH Pocket 的 **连接与设置** 面板新增「额度」卡片：打开设置或点刷新时，通过电脑端 DSH 的账号服务读取当前登录的 DeepSeek 账号信息与钱包余额。

## 显示内容

- **账号**：DeepSeek 账号显示名与脱敏联系方式（DSH 返回时显示；没有则显示“已登录 DeepSeek”）
- **充值余额**：`purchased` 钱包，按币种显示（如 `¥12.34`）
- **赠金余额**：`bonusWallets` 钱包（如 `¥3.50`）
- **更新时间**：读取完成的本机时间
- **查询用量 / 充值**：来自 DSH 账号状态里的 Platform 链接，点击后交给系统浏览器打开
- 右上角 44×44 的**刷新**按钮：重新向 DSH 账号服务读取

金额格式化沿用 DSH 桌面端的显示规则：两位小数向下取整、带千位分隔；小于 0.01 的正余额显示为 `<$0.01`（或 `¥0.01` 对应币种），负的小额显示为 `-¥0.01`。多个钱包用 ` · ` 连接。

## 数据来源与接口

手机端只调用桥接的受鉴权接口：

- `GET /api/account/quota`（需要 Bearer 令牌）→
  ```json
  {
    "signedIn": true,
    "balanceStatus": "ready",
    "purchased": [{ "currency": "CNY", "balance": "12.345" }],
    "bonus": [{ "currency": "CNY", "balance": "3.50" }],
    "profile": { "name": "…", "contact": "…" },
    "links": { "usageUrl": "https://…", "topUpUrl": "https://…" },
    "fetchedAt": 1798188000000
  }
  ```
  其中 `balanceStatus` 为 `ready`、`failed` 或 `signed_out`。未登录 / 凭证过期时 `signedIn: false`，不会请求平台余额接口。

桥接在 Host 侧使用 DSH 安装的 `deepseekAccount` 服务（`@deepseek-ai/dsh-deepseek-account`）：

1. `deepseekAccount.getState()` → 读取本地是否有已存授权，以及 `links.usageUrl` / `links.topUpUrl`
2. `deepseekAccount.getProfile(client)` → 账号显示名、脱敏联系方式（失败不影响余额显示）
3. `deepseekAccount.getBalance(client)` → `{status:'ready', value:[…], bonusWallets:[…]}` 或 `{status:'failed'}` / `null`
4. `client` 元数据 `{version, locale:'zh-CN', timezoneOffsetSeconds}` 由桥接按当前 DSH 版本与本机时区构造；与桌面端一样由 DSH 自己生成 Platform 请求头

这些调用只读取本地已保存的 DSH 登录授权，不把 token、cookie 或原始平台响应转发给手机；桥接只抽取需要的名称/联系方式和余额字符串，并限制长度、链接协议为 HTTP(S)。凭证过期或平台拒绝时，DSH 自己会按原有逻辑处理本地凭证。

## 状态与错误

- **桥接 < v1.2.2**：设置里仍显示「额度」区域，但提示电脑端 DSH 需要完全退出并重新打开到 v1.2.2；不会请求不存在的接口
- **未登录 DeepSeek 账号**：显示“未登录 DeepSeek 账号”的说明，不显示余额或操作链接；若使用 API Key，请在 DeepSeek 开放平台查看用量
- **余额读取失败**：显示“余额暂时读取失败，请点右上角刷新重试”；不会把失败显示成 0
- **读取中**：显示“正在读取额度…”，刷新按钮旋转并暂时禁用
- **已加载后刷新失败**：保留上一次成功显示的余额，提示“刷新失败，显示上次结果”
- **断开连接 / 配对失效**：清空额度数据；重新配对后需重新读取

## 边界

- 这是**只读额度显示**：不能从手机充值、登录或修改 DSH 账号；这些仍需要在电脑端 DSH / DeepSeek 开放平台完成
- 余额每次打开设置或点刷新时读取，没有后台推送或持久化缓存
- 实际能否显示取决于 DSH 是否已登录 DeepSeek 账号且账号服务可访问（电脑需在线且能访问 Platform）
- 本版需要 DSH 桌面端 v1.2.2 后端（`deepseekAccount` 端点），因此**需要重启 DSH 桌面端**；手机需要安装 v1.2.2 新前端才能看到额度卡片
- 已在隔离测试桥接和模拟账号服务下完成手机视口端到端验证；没有在真实 DeepSeek 账号上打印或验证实际余额数据（不会在测试中读取你的账号凭证）

## 测试

- `node tools/tests/quota.test.mjs`（5 项）：端点鉴权与特性标志、已登录钱包/资料/链接脱敏、余额失败、未登录/凭证过期不查平台、账号服务缺失 503
- `node tools/quota-flow.mjs`（隔离测试桥接 + 手机视口 Edge）：设置中显示账号、充值余额、赠金余额、更新时间、用量/充值链接、44×44 刷新按钮；刷新后余额更新；小于一分钱的 USD 显示 `<$0.01`；退出登录状态显示说明且隐藏余额与链接；无 JS/控制台错误
