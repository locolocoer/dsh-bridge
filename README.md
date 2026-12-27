# DSH Pocket

**把 DSH 放进口袋。** 一个连接你本机 DeepSeek Harness 的手机客户端：在手机上看会话、读进度、直接发消息，让电脑上的 DSH 继续干活。

**电脑不在身边也能用。** 不要求手机和电脑在同一个 Wi-Fi：在家可以局域网直连；在外通过你自有的 **FRP + HTTPS 域名** 访问公网入口。没有云端中转。

项目包含 **Android APK、iOS 原生客户端（无签名 IPA，由 GitHub Actions 构建）**、手机浏览器版、本机 DSH 桥接插件和配对中心。

GitHub 仓库：<https://github.com/locolocoer/dsh-bridge>

- iOS 无签名 IPA：[GitHub Release `ios-v1.2.12`](https://github.com/locolocoer/dsh-bridge/releases/tag/ios-v1.2.12) · [本地副本](dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa)
- [iOS 打包工作流](https://github.com/locolocoer/dsh-bridge/actions/workflows/ios-unsigned.yml)
- [FRP 公网远程访问详细指南](deploy/frp/README.md)
- [OSS 发布说明](deploy/oss/README.md)

### 已部署的公网入口（实际生效）

**<https://fdx.flyingfry.cc/dsh-pocket>** —— 复用现有 `fdx.flyingfry.cc` 的 Nginx HTTPS 证书，`/dsh-pocket/` 路径反代到 FRP `remotePort 8900` → fnOS frpc → 电脑 `192.168.31.199:47821`。

已实测：公网 `/api/health` 返回 200；`/pair` 与 `/api/admin/info` 返回 404；从外网直连 `47.97.161.115:8900` 被 iptables 拦截；并且已通过该公网 HTTPS 地址走通手机界面“配对 → 新建会话 → 发送消息 → 收到 DSH 回复”。

### OSS 分发与“App Store JSON”（已发布）

阿里云 OSS 前缀 `fryappstore/dsh-pocket/`，公共基址 `https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket`：

- **第三方软件源 JSON（轻松签 / 全能签 / AltStore 导入）**：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/software-source.json>
- **iOS 最新版元数据 JSON**：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/ios-latest.json>
- **Android 最新版元数据 JSON**：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/android-latest.json>
- 图标：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/icon-512.png>
- iOS 手动下载 ZIP：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.12/DSH-Pocket-iOS-1.2.12-unsigned.ipa.zip>
- Android 手动下载 ZIP：<https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.12/DSH-Pocket-Android-1.2.12.apk.zip>

`software-source.json` 已在 OSS 上实际发布并通过回读校验（[Publish OSS release run 52113779549](https://github.com/locolocoer/dsh-bridge/actions/runs/52113779549)）：`latestVersion: 1.2.12`、Bundle `cn.dsh.pocket`、`signed: false`、iOS `.ipa.bin` 与 Android `.apk.zip` 哈希全部一致。OSS 默认域名禁止直接下载 `.apk` / `.ipa`，所以对外提供 ZIP 包装；iOS 软件源下载地址指向同字节的 `.ipa.bin`。

> 这是**第三方软件源 JSON**，不是官方 Apple App Store 安装源。DSH Pocket 没有上架 App Store（`signed:false`、无 App Store Connect 记录）；官方查询 JSON `https://itunes.apple.com/lookup?bundleId=cn.dsh.pocket&country=cn` 当前返回 `resultCount: 0`。导入源后可以用轻松签/全能签/AltStore 等以你的 Apple ID 重签安装。

### HIG 改造（v1.1.3）

按 Apple HIG 评审记录重做手机端（[完整评审与 token 记录](docs/HIG-REDESIGN.md)）：

- **可访问性**：移除 `maximum-scale=1` 与 Android 强制缩放锁定；正文 17px、最小可见文字 11px、全部用 `rem`；iOS 增加 `-apple-system-body` 动态字号支持，保留 pinch zoom。
- **触控**：所有可见按钮最小 44×44 CSS px；表单、筛选分段、关闭/返回/发送/停止等全部统一。
- **外观**：品牌 teal + 中性分组表面；设置里新增「外观：跟随系统 / 浅色 / 深色」并持久化；iOS 原生壳与 Android `values-night` 跟随系统；`prefers-color-scheme` 在脚本运行前也能生效；尊重 `prefers-reduced-motion`。
- **对比度**：42 组浅/深色文字-背景组合全部 ≥ 4.5:1（最低 4.73:1），由 `tools/check-contrast.mjs` 实测；旧界面最低曾只有 2.09:1。
- **层级与工艺**：工作区头部 + iOS inset grouped 会话行（单一 surface、细分隔线、去掉逐卡阴影）；不再按 hash 随机分配工作区颜色；搜索/筛选分段、历史消息、输入栏、底部 sheet、代码块与设置均跟随语义颜色。

![深色会话列表](screenshots/12-sessions-dark.png)

### 手机端直接访问聊天里的文件（v1.1.4）

DSH 回复中的本地文件引用不再只是字符串：本地 Markdown 链接、绝对路径、行内代码中的路径会被解析为**可点击的文件卡片**（仅真实存在的文件）。

- 点文件卡片打开应用内查看器：Markdown 文档按排版渲染；文本/代码显示行号，支持 `#L10-L11` 行高亮定位；图片、PDF、音频、视频内嵌查看/播放；压缩包/APK/IPA 等显示说明卡片。
- 右上角分享/下载：v1.1.4 的 iOS 原生壳弹出系统分享面板（可“存储到文件”、AirDrop、其他 App 打开）；浏览器/Android 使用标准下载回退。
- **安全范围**：只有该会话已加载消息中**真实引用过的文件**才被授权；授权按会话隔离、保存在桥接内存并 24 小时过期；目录穿越、软链接指向未授权文件、工作区内未提及文件都返回 403。单文件上限 256 MB。
- 实现与边界详见 [`docs/FILE-ACCESS.md`](docs/FILE-ACCESS.md)；端到端截图见下方 `13-chat-files.png`、`14-file-text.png`、`15-file-image.png`。

> 此处支持的是**消息文本中的本地文件引用**；v1.1.5 起也从手机上传图片/文件，并展示 DSH 原生附件块（见下一节）。

### 手机端上传图片和文件（v1.1.5）

输入框左侧新增**回形针**按钮：从手机选择图片或文件，可带文字或只发附件；上传完成显示“已就绪”，发送后附件作为真实 DSH 用户消息内容块进入会话。

- 图片显示内联缩略图；文件显示可点击文件卡片；点开可在应用内查看（与 v1.1.4 的查看器共用）
- 支持多选、一条消息最多 20 个附件；图片 ≤ 50 MB，普通文件 ≤ 100 MB；支持 PNG/JPEG/WebP/GIF，HEIC/HEIF/AVIF 等浏览器可解码图片会先在手机端转成 JPEG
- 上传经过鉴权：桥接流式转发给 DSH `fileUploads` 暂存并拿到本会话 `receiptId`，发消息时由 DSH 将 receipt 解析成持久的 `image` / `file` 附件块
- 失败可点按重试；文字和已就绪附件会恢复，不会丢
- Android 原生 WebView 新增系统文件选择器；iOS WKWebView 使用系统 `<input type=file>`。实现、限制、安全边界见 [`docs/UPLOADS.md`](docs/UPLOADS.md)
- **v1.1.6 修复**：上传请求返回错误（例如电脑端 DSH 仍在运行旧版桥接、接口 404）时，界面会退出“上传中… 99%”，显示“上传失败 · 点按重试”和明确提示；404 时提示需完全退出并重开 DSH。之前失败回调提前清空了当前 XHR，所以错误不会刷新到界面。

![待发送的附件](screenshots/16-composer-attachments.png)

### 手机调整权限模式与处理权限审批（v1.2.0）

输入框上方新增**当前会话权限胶囊**，可选择 DSH 的三种官方权限预设：

- **仅可查看**（`read-only`）：只读查看，不修改文件
- **工作区内修改**（`workspace-write`）：可以修改工作区，越界/更高权限操作会请求审批
- **完全权限**（`danger-full-access`）：减少确认步骤，可直接执行敏感操作、修改文件或运行外部命令；切换前必须在手机上阅读风险说明并勾选确认

权限切换写入 DSH 官方 `permissionPresets` 服务，只影响当前会话，不改变其它会话或默认设置。若 DSH 配置了实验性的自动审查，也会出现在列表中。

**手机上直接审批**：当 DSH 有工具操作需要你批准时，输入框上方出现审批卡片（工具名、本地化原因、**拒绝** / **允许一次**）；在会话列表页会看到待审批入口。v1.2.7 起**按消息来源路由**：来自手机消息的审批只在手机显示，来自电脑本地消息的审批只在电脑显示；没有 20 秒宽限、没有超时跨设备转交。审批是 DSH 原生的**一次性授权**（允许一次或拒绝），不会提供“始终允许”，原始 `approval/asked`/`approval/decided` 审计由 DSH 记录。

实现与安全边界见 [`docs/PERMISSIONS-APPROVALS.md`](docs/PERMISSIONS-APPROVALS.md)。

![权限模式选择](screenshots/19-permission-sheet.png)

![完全权限风险确认](screenshots/20-permission-confirm.png)

![手机权限审批](screenshots/21-approval-request.png)

**v1.2.1 布局修正**：会话正在回复时，权限胶囊、发送方式按钮（“排队发送 / 立即插话”）和提示文字现在固定在同一行，不再上下错开；提示缩短为“回复运行中”，窄屏时文字可省略，按钮不换行。

![权限、排队发送与提示同一行](screenshots/22-composer-controls.png)

### 设置里查看账号额度（v1.2.2）

**连接与设置** 中新增「额度」卡片：打开设置会通过电脑端 DSH 的 `deepseekAccount` 服务读取当前登录的 DeepSeek 账号与钱包余额。

- 显示账号名称、脱敏联系方式、**充值余额**、**赠金余额**和更新时间
- 右上角刷新按钮 44×44，点按重新读取；读取中按钮旋转
- `查询用量` / `充值` 链接来自 DSH 账号状态，用系统浏览器打开
- 金额显示沿用 DSH 规则（两位小数、`<$0.01`、千位分隔）；未登录、读取失败、桥接版本过旧都有独立说明，不会把失败显示为 0
- 只读：不能从手机充值或登录；未登录 / API Key 账号会提示去电脑端或开放平台查看
- 实现、接口和安全边界见 [`docs/QUOTA.md`](docs/QUOTA.md)

![设置里的账号额度](screenshots/23-quota-settings.png)

### 切换当前会话的模型与推理等级（v1.2.3）

输入框上方新增两个胶囊：**模型**和**推理**（只有当前模型的 DSH 适配器公布了推理等级时才显示）。

![输入框上方的模型与推理胶囊](screenshots/24-composer-model-row.png)

- 点模型胶囊打开按提供方分组的模型列表，当前模型带勾选标记，并显示 DSH 给出的模型说明
- 点选新模型后提交给 DSH `sessionController.selectModel`，从下一次请求开始生效；运行中的步骤保留开始时的模型
- 选择模型时由 DSH 应用该模型的默认推理等级
- 点推理胶囊只列出当前模型公布的等级（如高、最高），选择后带上精确的等级 ID；没有推理元数据的模型不显示推理胶囊
- 选择同时会由 DSH 在后台更新其默认模型/默认推理等级（与桌面端行为一致）；当前会话立即使用新选择
- 查看模型面板：[模型选择](screenshots/25-model-picker.png) · [推理等级](screenshots/26-reasoning-picker.png)
- 需要电脑端 DSH 与手机 App 都到 **v1.2.3**；旧桥接下两个胶囊隐藏，不会请求新接口
- 接口、DSH 数据来源与限制见 [`docs/MODEL-SELECTION.md`](docs/MODEL-SELECTION.md)

### 手机优先审批，修复电脑弹窗残留（v1.2.4，已被 v1.2.7 来源路由取代）

真机测试确认：v1.2.0–v1.2.3 中手机点“允许”后 DSH 实际已记录 `allowed-once` 并继续执行，但电脑端审批弹窗仍然留着，需要再点一次电脑才消失。原因是 DSH 一旦把审批转发给桌面 UI，桌面会在本地保留到它自己作答，手机从另一应答者返回结果并不能撤回那张卡片。

v1.2.4 改为：

- 审批先只给手机；手机在宽限内“允许一次 / 拒绝”时直接返回 DSH，**电脑端从未收到这次审批请求**，所以没有残留弹窗
- 默认宽限为 **20 秒**（手机 SSE 已连接时）；超时未处理则先撤回手机卡片，再交给电脑端。转到电脑后手机不能再答，继续提交会得到 404 和“已转到电脑端或已经结束”的提示
- 桌面应答者不可用（`unavailable`）时，审批重新出现在手机上并继续等待
- 请求创建时没有手机事件流连接，则只等约 1.5 秒就交给电脑端，避免手机离线时卡住桌面
- 手机卡片底部新增说明：“审批优先在手机处理；若手机暂未处理，会自动转到电脑端。”
- 需要 **DSH 桌面端与手机 App 都更新到 v1.2.4**；DSH 必须完全退出再重开才会加载新逻辑

实现、真机排查与边界见 [`docs/PERMISSIONS-APPROVALS.md`](docs/PERMISSIONS-APPROVALS.md)。

### 扫码连接与配对码输入修复（v1.2.5）

配对页新增原生 **扫码连接**，并修复配对码输入框“点一次键出现两个字母”：

- **扫码连接**（仅 v1.2.5 原生 App，按钮在浏览器/旧 App 中隐藏）：第一次点击时申请相机权限，打开全屏二维码扫描页；扫到电脑配对中心的 App 深链或网页配对链接后，复用粘贴链接的解析流程自动填入地址与配对码并配对
  - Android：新增 `QrScanActivity`，用系统相机 + 随 APK 打包的 ZXing core 3.5.3（Apache 2.0，离线 jar）识别，声明 `CAMERA` 权限与相机硬件非必需
  - iOS：新增 `QRScanViewController`（AVFoundation 元数据输出，仅 `.qr`），`Info.plist` 增加相机用途说明
  - 扫码结果只当文本交给网页校验；任意无关 QR 只会提示无法识别，不会被当作 URL 打开
- **配对码输入**：旧版在每次 `input` 时回写大写/连字符，中文输入法 composition 或小写输入时会被键盘重放；同时 OTP autofill 与强制大写也会干扰。现在输入期间不再改写 `input.value`，只在 `compositionend` / `blur` 整理，提交时仍统一 `normalizeCode()`；移除 `autocomplete="one-time-code"` 与 `autocapitalize="characters"`，视觉大写交给 CSS
- 扫码/粘贴链接仍走原有一次性配对码与设备令牌校验；配对码 10 分钟失效规则不变
- 详见 [`docs/PAIRING.md`](docs/PAIRING.md)

### 手机回答 DSH 提问（v1.2.6）

测试发现：在本会话提问时，**手机 DSH Pocket 看不到问题，只在电脑上显示**。v1.2.6 把 DSH `ask_user_question` 的提问接入手机：

- 会话中收到提问时，输入框上方先于审批卡片出现「DSH 想问你」卡片，直接显示问题、表头、详情与选项
- 单选题点选一个；多选题可勾选多个；「其他回答」可填写文字（单选题填文字会代替选项；多选题文字作为补充；无选项题只有文字输入）
- 一个批次多个问题按顺序显示，点“提交回答”一次提交；空选择且无文字视为跳过该题
- 多批提问按先到先答排队；在会话列表页时有「有 N 个提问等待回答」入口
- v1.2.6 初版与审批共用 20 秒宽限；**v1.2.7 已改为按消息来源路由**：手机消息回合的提问只在手机显示并一直等待手机（不转交桌面），电脑本地消息回合的提问只在电脑显示（不进入手机队列）。详见下方 v1.2.7。
- 只处理普通提问；带 `intent`（plan-review/approval 专用呈现）或子代理的提问仍走桌面；未接入 timed ask 的 continued/pending 远程回答
- 需要 **DSH 桌面端与手机 App 都更新到 v1.2.6**，并完全退出再打开 DSH 桌面端
- 接口、答案校验与安全边界见 [`docs/QUESTIONS.md`](docs/QUESTIONS.md)

### 按消息来源路由审批与提问，取消 20 秒宽限（v1.2.7）

用户要求：手机发送的消息产生的审批/提问应显示在手机上，不应超时撤回再显示到本地；电脑本地发送的消息产生的审批/提问应显示在本地。v1.2.7 改为按**发起本轮消息的设备**路由，审批与 `ask_user_question` 提问使用同一规则：

- **手机 DSH Pocket 发送的消息** → 本轮审批/提问只进手机队列，手机卡片持续保留直到作答、工具取消或桥接关闭；**不调用桌面应答者**，也不会超时转交。手机断线时请求留在桥接内存，重连后通过 SSE 快照再次显示
- **电脑 DSH 窗口本地发送的消息** → 本轮审批/提问立即走原来的 DSH 桌面应答链路；**不创建手机待审批/待答记录**，电脑端无应答者时也不会回退到手机
- 来源判定：桥接把手机消息的 DSH `requestId` 标记为 `dshpocket-…`；DSH 会把它记到 `user/message.source.rpcId`。桥接通过 `session/event` 跟踪每会话 `turn/start` → `user/message`（`source.kind` 为 user/retry，按 `rpcId` 前缀判断）→ `turn/end`，得到当前回合来源
- 同一回合中手机 steer 插话会更新最新人工消息来源；排队到下个回合的手机消息在该回合真正开始前不影响仍在执行的本地回合；来源未知（例如桥接在回合中途重新加载）时按本地处理
- 取消 20 秒宽限与 `approvalPhoneGraceMs` 参数；卡片底部说明改为“这条审批/提问来自你在手机上发送的消息，只会在手机显示。”
- 旧版 v1.2.6 及以前的中继处理器、移动端 20 秒提示逻辑均更新；需要 **DSH 桌面端与手机 App 都更新到 v1.2.7** 并重启 DSH
- 设计、来源追踪细节与测试见 [`docs/PERMISSIONS-APPROVALS.md`](docs/PERMISSIONS-APPROVALS.md)、[`docs/QUESTIONS.md`](docs/QUESTIONS.md)

### 手机实时执行进度与工具可观测性（v1.2.8）

用户反馈：发消息后手机端只能看到“在思考 / 调用工具”一类笼统状态，可观测性不够。v1.2.8 把 DSH 会话事件里的工具活动整理成手机上的**实时执行进度卡片**：

- 运行期间在聊天末尾默认展开「DSH 正在执行」卡片：摘要显示 `第 N 步 · M 次工具 · 用时 …`
- 每次工具调用显示状态（运行中/完成/失败）、语义标题、工具名与输入摘要、耗时；能看出具体在做什么，例如 `pwsh · 命令首行（共 N 行）`、`读取 package.json`、`修改 2 个文件 · +3 −1 行`、`搜索 “needle”`、`打开 github.com`
- 有文本输出时显示首行摘要，并可展开「查看输出 · N 行」看最多 1200 字符的预览（超出标记已截断）；失败工具标红并保留错误预览
- 当前没有运行中的工具时，卡片底部显示「模型正在思考下一步…」；**不暴露模型隐藏推理正文**（reasoning 块仍只在 Host），也不发图片/二进制输出
- 回合结束后保留折叠的「本轮处理记录」，可展开回看本轮工具活动；最多保留最新 40 次工具调用，更早的只计数显示
- 输出的凭据样式文本（`sk-…`、`ghp_…`、`AKIA…`、`Bearer …` 等）会脱敏；敏感参数 key 显示 `[已隐藏]`
- 后端 `normalizeRecords` 新增 `progress`，`GET /api/sessions/:id` 返回 `progress` 视图；SSE 变化与运行中轮询驱动手机刷新，加载更早消息不会覆盖当前进度
- 需要电脑端与手机 App 更新到 **v1.2.8**；旧桥接不返回 `progress` 时手机回退原来的状态提示
- 详见 [`docs/ACTIVITY.md`](docs/ACTIVITY.md)

### 已归档会话不再显示（v1.2.9）

- 手机会话列表不再显示在 DSH 中已归档的会话；工作区分组里的会话数量也随之减少
- 归档状态来自 DSH 权威的 Host 服务 `workspaceRegistry.archivedSessionIds`；桥接在每次 `GET /api/sessions` 时按当前归档集合过滤，**`?all=1` 也不返回已归档会话**（`blank` / `subagent` 仍只在默认列表隐藏）
- 监听 DSH `workspace/session-archived` 与 `workspace/session-unarchiving` 事件广播 `changed`；手机即使在聊天页也会立即刷新会话列表，列表页轮询/手动刷新继续兜底
- 取消归档后会话重新出现；归档数据本身不被修改，手机暂不提供归档按钮；已打开的会话详情仍可读取
- 需要电脑端与手机 App **v1.2.9**（DSH 完全退出重开）
- 详见 [`docs/ARCHIVED.md`](docs/ARCHIVED.md)

### 手机语音输入（v1.2.10）

- 输入框与发送按钮之间新增麦克风按钮（44×44），点击说话；识别结果**只填入输入框**，可继续编辑后发送，不会自动发送
- **Android 原生 App**：调用系统 `RecognizerIntent.ACTION_RECOGNIZE_SPEECH` 对话框，取第一条识别结果；不新增 `RECORD_AUDIO` 权限（麦克风由系统识别器 App 使用）
- **iOS 原生 App**：新增 `VoiceInputViewController`，用 `SFSpeechRecognizer` + `AVAudioEngine` 实时转写，显示原生全屏界面与“取消/完成”；`Info.plist` 新增麦克风与语音识别用途说明；通过 `startVoiceInput` JS bridge 返回识别文本
- **手机浏览器**：使用 Web Speech API (`SpeechRecognition`/`webkitSpeechRecognition`) 作为回退，支持再点一次停止；通常需要 HTTPS 或 localhost
- 识别中按钮高亮脉冲，底部提示“正在听你说话…”；识别结果插入到开始录音时的光标/选区位置（期间内容被改动则追加到末尾），自动保存草稿并调整输入框高度
- 空结果、无权限、无识别服务、切换会话等都有对应中文提示
- 需要 **手机 App v1.2.10**；旧 App/不支持语音的浏览器按钮隐藏；需要电脑端桥接 v1.2.10 以匹配新的发版（语音识别本身在手机端完成，不上传音频给桥接）
- 详见 [`docs/VOICE.md`](docs/VOICE.md)

### 语音输入自动标点（v1.2.11）

用户反馈：语音输入可以使用，但识别结果没有逗号。v1.2.11 优先启用系统原生标点，并在完全没有标点时做保守兜底：

- **iOS 16+**：`SFSpeechAudioBufferRecognitionRequest.addsPunctuation = true`，Apple Speech 在结果中加入逗号、句号、问号（iOS 15 无此属性，会走网页层兜底）
- **Android 13+ (API 33+)**：`RecognizerIntent.EXTRA_ENABLE_FORMATTING = RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY`，让系统识别器返回格式化文本（按 Android 文档结果列表前两条依次为格式化/原始，取第一条）；效果取决于手机语音识别实现
- **网页层兜底**：仅在结果**完全没有任何标点**且包含中文时，在常见连接词（但是/不过/然后/所以/因为/另外/而且/如果/虽然/比如/例如/同时/于是…）前补逗号，句末补 `。`；若以 `吗/呢/为什么/怎么/怎么样/什么/哪里/谁/是不是/能不能/有没有` 等结尾则补 `？`。已有任何标点、英文或 URL 不改
- 兜底标点是启发式的，可能有个别位置不理想；识别结果仍先填入输入框供编辑，不会自动发送
- 需要 **手机 App v1.2.11**（iOS 原生标点需 iOS 16+；Android 格式化需 Android 13+ 且系统识别器支持）
- 详见 [`docs/VOICE.md`](docs/VOICE.md#标点处理v1211)

### 手机查看子智能体（v1.2.12，DSH 0.4.0-rc.1）

用户反馈：DSH 升级到 0.4 后主会话很快结束，但子智能体仍在工作，手机上看不到它们以及在干嘛。v1.2.12 适配 DSH 0.4 的子会话体系：

- DSH 0.4 的子智能体是独立子会话（`origin: subagent`、`parentSession`、`subagent/descriptor` 的 label/mode）；桥接继续不在主列表单独列子会话，但为每个可见父会话汇总 `subagentsRunning` / `subagentsTotal`
- 主会话详情 `GET /api/sessions/:id` 新增 `subagents` 数组：通过 `subagents.listDescendants(root)` 取后代，逐个用新的子会话地址 `{kind:'subagent', parentSessionId, childSessionId, mode}` 调 `controller.events`（旧 `{kind:'session'}` 对子会话会返回 409），返回标签、name/path、depth、running、当前 `activity`、与主会话同结构的 `progress`（当前工具标题、输入摘要、最近工具调用/输出预览）和最新预览
- 手机列表：父会话 running 为 false 但子智能体 running 时显示「子智能体 N 运行中」徽章，并计入“运行中”计数与筛选
- 手机会话页：顶部显示「N 个子智能体正在工作…」；聊天末尾出现默认展开的「子智能体正在工作」卡片：每个子智能体显示任务标签、运行状态/步骤/工具次数、`正在执行：标题 · 输入摘要` 或「正在思考下一步…」、结束后的输出摘要；「最近活动」可展开最近 6 条工具记录；全部结束后折叠为「子智能体最近任务」
- 子会话的 `session/event` 现在也会通知它的父会话，手机在主会话页会随子智能体每次工具调用刷新；轮询在主会话已停但仍有子智能体 running 时保持快速刷新
- 只看运行中或最近 24 小时的后代（最多 12 个）；子会话读取失败/服务缺失不影响主会话；只读、不提供在手机上继续/中断子智能体
- 需要 DSH 0.4.0-rc.1+ 与桥接/手机 App v1.2.12（旧 DSH 没有 `subagents` 服务时返回空数组）
- 详见 [`docs/SUBAGENTS.md`](docs/SUBAGENTS.md)

![DSH Pocket 配对中心](screenshots/00-pair-center.png)

## 先理解：两种连接方式

| 方式 | 适合 | 手机地址 | 传输 |
|---|---|---|---|
| 局域网直连 | 手机和电脑在同一个 Wi-Fi | `http://<电脑局域网IP>:47821` | 局域网 HTTP（可信 Wi-Fi） |
| **FRP 公网远程** | 电脑在家/办公室，手机在 4G/5G 或任意 Wi-Fi | 当前：`https://fdx.flyingfry.cc/dsh-pocket` | HTTPS |

桥接有两个独立监听端口：

- **47821（公网/客户端 API）**：只提供手机需要的 API 和手机网页；没有管理路由。FRP / 反向代理只映射这个端口。
- **47822（本机管理/配对中心）**：固定只监听 `127.0.0.1`，不映射、不暴露到公网。**永远不要把 47822 放进 FRP。**

当前实际部署（复用你现有网关的 frps / fnOS frpc / BT Nginx，无需新域名或新证书）：

1. **fnOS frpc**（0.72.0）已新增 `dsh-pocket` TCP 代理：`localIP=192.168.31.199, localPort=47821 → remotePort=8900`，并通过热重载生效。
2. **47.97 Nginx** 的 `fdx.flyingfry.cc` HTTPS vhost 已新增：精确 `/dsh-pocket` → 301 `/dsh-pocket/m/`；`location ^~ /dsh-pocket/` 剥离前缀后反代到 `http://127.0.0.1:8900/`。其余路径仍走原来的 Nasdaq100 服务（`127.0.0.1:8899`）。
3. **公网直连 8900 被拦截**：47.97 上新增 `dsh-pocket-port-guard.service`，iptables 只允许回环访问 TCP 8900；公网只能经 Nginx 443 + HTTPS 证书进入，不会明文暴露 8900。
4. 本机 `public-url.txt` 已写入 `https://fdx.flyingfry.cc/dsh-pocket`；配对中心默认显示 **公网 · fdx.flyingfry.cc/dsh-pocket**，二维码/链接也都使用该公网地址。

若换域名或重建网关，可参考 [`deploy/frp/README.md`](deploy/frp/README.md) 的两种方案（现有 Nginx 路径前缀，或独立域名的 FRP `https2http` 示例 [`frpc.toml.example`](deploy/frp/frpc.toml.example)）。

> 重要安全边界：**公网端口 47821 上根本没有 `/pair`、`/api/admin/*` 路由**，即使通过 FRP 进来并伪造 `Host: 127.0.0.1` 也只会得到 404。管理面只在 `127.0.0.1:47822`，所以把 47821 交给 FRP 不会暴露配对管理页面。

## 立即开始

### 1. 打开电脑上的配对中心

双击项目根目录的 **`打开配对中心.cmd`**，或在这台电脑的浏览器打开：

<http://127.0.0.1:47822/pair>

> 插件（v1.2.12）已安装并在当前 DSH 桌面版中启用：
>
> - 公网 API：`0.0.0.0:47821`（FRP 的目标）
> - 本机管理：`127.0.0.1:47822`（配对中心）
>
> 如果端口被占用，桥接会顺延；`打开配对中心.cmd` 会读取 `runtime.json` 的实际端口。

### 2. 在手机上配对

**Android（推荐，安装 APK）**

1. 安装 Android 包：可直接用 [`DSH-Pocket-Android-1.2.12.apk`](dist/DSH-Pocket-Android-1.2.12.apk)，或下载 [OSS Android ZIP](https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.12/DSH-Pocket-Android-1.2.12.apk.zip) 解压后得到 APK 再安装（系统会提示允许“安装未知应用”）。
2. 打开 **DSH Pocket**。首次打开会看到“把 DSH 带在身边”。
3. 在配对中心的“电脑的网络地址”下拉框选择要长期使用的入口：
   - **外网使用（当前已部署）**：选 **公网 · fdx.flyingfry.cc/dsh-pocket**，此时二维码和链接使用 `https://fdx.flyingfry.cc/dsh-pocket`；
   - **只在家用**：选局域网地址，例如 `http://192.168.31.199:47821`。
4. 保持 **App 扫码**，用手机相机扫描二维码；手机会通过 `dshpocket://pair?...` 打开 App 并自动配对。不在电脑旁时，可复制二维码下方的配对链接发到手机，在 App 首页点 **粘贴配对链接，自动填写**。
5. 如果相机没有自动打开 App：在 App 的“电脑地址”填所选地址、再填 8 位配对码，点 **连接我的 DSH**。

> 使用公网配对前请确认 DSH 与 fnOS 上的 frpc 正常运行，且 `https://fdx.flyingfry.cc/dsh-pocket/api/health` 返回 200。配对时手机若在电脑旁，可以直接扫描屏幕；之后出门即可用移动网络。

**iPhone（原生 App，无签名 IPA 需自行重签）**

1. 获取 iOS 包：下载 [OSS iOS ZIP](https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.12/DSH-Pocket-iOS-1.2.12-unsigned.ipa.zip) 解压，或用 [`DSH-Pocket-iOS-1.2.12-unsigned.ipa`](dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa) / [GitHub Release](https://github.com/locolocoer/dsh-bridge/releases/tag/ios-v1.2.12)；也可以直接把 [软件源 JSON](https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/software-source.json) 导入轻松签/全能签/AltStore 后安装（它会下载未签名 IPA 并由工具重签）。
2. **无签名 IPA 不能直接安装**。请用 Sideloadly / AltStore / Xcode 等工具，以你自己的 Apple ID（免费账号约 7 天有效）或开发者证书重签名后安装到 iPhone；支持 TrollStore 等永久签名环境的设备也可直接使用该 IPA。
3. 打开 **DSH Pocket**，在配对中心选择 **公网 · fdx.flyingfry.cc/dsh-pocket**（外网使用）或局域网地址，点 **App 扫码**；扫不开时手动填地址与配对码，或复制配对链接后在 App 首页点“粘贴配对链接”。iOS 读取剪贴板时请允许“粘贴”；系统询问“本地网络”权限时（局域网配对或访问本地地址时需要）请允许。
4. 外网配对走的是公网 HTTPS 地址，**不要求手机和电脑在同一 Wi-Fi**。

原生 iOS 客户端特性：iOS 15+、arm64、WKWebView + 共享手机界面、`dshpocket://` 深链、原生剪贴板桥、原生 `confirm/prompt` 对话框、键盘避让、硬件安全区适配。Bundle ID 为 `cn.dsh.pocket`。

**iPhone / 其他手机（不想重签时，无需安装的浏览器版）**

在配对中心切换到 **浏览器直接用**，扫描二维码或打开页面上的配对链接。页面会自动打开并完成配对；之后也可以直接访问 `https://<域名>/m/`（FRP 公网）或 `http://<电脑局域网IP>:47821/m/`（同一 Wi-Fi）。把这个页面添加到主屏幕即可像应用一样使用。

### 3. 开始使用

- 在 **会话** 页搜索标题或项目，点任意会话查看最近消息。
- 在底部输入框发消息，点圆形箭头发送。DSH 正在运行时，可在输入框上方切换 **排队发送** / **立即插话**，也可以点 **停止**。
- 点 **新对话** 选择项目，新建一个工作目录内的会话。
- 右上角齿轮里可以查看连接信息、DSH 版本，或只在这台手机上断开连接。
- 要彻底撤销一部手机的访问权限，请在电脑配对中心“已配对的设备”里点 **移除**。

> 历次验收在本机 DSH 中创建了若干名为“DSH Pocket 连接测试”的测试会话，并实际收到模型回复 `pocket-ok`。它们可以在 DSH 侧栏归档或删除。

## 界面预览

| 配对（首次打开） | 会话列表 | 发送后 DSH 正在处理 |
|---|---|---|
| ![配对](screenshots/01-connect.png) | ![会话列表](screenshots/02-sessions.png) | ![正在运行](screenshots/05-chat-sending.png) |

| 收到回复 | 新对话选择项目 | 连接与设置 |
|---|---|---|
| ![收到回复](screenshots/07-chat-reply.png) | ![新对话](screenshots/03-new-session.png) | ![设置](screenshots/09-settings.png) |

| 深色会话列表 | 深色连接与设置 |
|---|---|
| ![深色会话列表](screenshots/12-sessions-dark.png) | ![深色设置](screenshots/11-settings-dark.png) |

| 聊天里的文件卡片 | 文件行号预览（高亮链接行） | 图片文件预览 |
|---|---|---|
| ![聊天文件](screenshots/13-chat-files.png) | ![文本预览](screenshots/14-file-text.png) | ![图片预览](screenshots/15-file-image.png) |

| 输入框待发送的图片与文件 | 发送后的图片缩略图与文件卡片 | 会话附件查看器 |
|---|---|---|
| ![待发送附件](screenshots/16-composer-attachments.png) | ![已发送附件](screenshots/17-sent-attachments.png) | ![会话附件查看器](screenshots/18-attachment-preview.png) |

按工作区划分的会话列表（收起 DSH 工作区后，可同时看到其它工作区）：

![按工作区划分会话](screenshots/10-workspaces.png)

## 已实现功能

- **会话列表（工作区分组）**：以工作区文件夹为单位分组，显示工作区名称、完整路径、会话数与运行中数量；组内按最近活跃排序，显示标题/预览/运行状态/更新时间。点击工作区标题可折叠或展开并记住状态；搜索和“运行中”筛选仍保持工作区分组，并显示匹配数/总数。
- **HIG 移动体验（v1.1.3）**：语义浅/深色 token（设置里可切「跟随系统 / 浅色 / 深色」）、iOS 动态字号支持、允许缩放、所有按钮 ≥44×44、正文 17px/最小可见文字 11px；42 组文字对比度全部 ≥4.5:1；iOS 原生壳与 Android `values-night` 随系统外观切换。
- **会话详情**：最近 140 条消息窗口、向前加载更早消息、日期分隔、用户气泡与 DSH 回复卡片。
- **Markdown 渲染**：标题、列表、粗体/删除线/行内代码、链接、代码块（带复制按钮）；只保留文本，不执行远程脚本。
- **手机访问聊天文件（v1.1.4）**：消息中的本地 Markdown 链接、绝对/相对路径、行内代码文件名解析为可点击文件卡片（44×44 触控）；应用内查看 Markdown、文本/代码（行号与 `#L` 高亮）、图片、PDF、音频、视频；其他文件显示说明卡片并支持系统分享/下载；仅授权当前会话真实引用过的文件（24 小时、按会话、realpath 精确匹配、≤256 MB）。详见 [`docs/FILE-ACCESS.md`](docs/FILE-ACCESS.md)。
- **手机上传图片和文件（v1.1.5）**：输入框回形针选择器（支持多选/仅附件），图片缩略图与文件卡片，上传进度/失败重试/移除；流式上传到 DSH `fileUploads` 后取得会话 `receiptId`，发消息时转成原生 `image`/`file` 附件块；发送后内联显示图片、文件可点开查看。客户端限 20 个/条、图片 50 MB、文件 100 MB；HEIC 等浏览器可解码图片先转 JPEG。Android 原生文件选择器；详见 [`docs/UPLOADS.md`](docs/UPLOADS.md)。
- **权限模式与手机审批（v1.2.0，v1.2.7 来源路由）**：输入框上方权限胶囊显示当前会话的 DSH 权限预设（仅可查看 / 工作区内修改 / 完全权限），通过 DSH `permissionPresets` 服务切换；完全权限有风险确认和勾选门槛。DSH `approval/request` 请求按当前回合消息来源路由：手机发送的消息 → 审批只在手机显示并等待手机作答；电脑本地消息 → 审批只在电脑 DSH UI 显示。没有 20 秒宽限、没有跨设备转交；一次授权，不提供始终允许。详见 [`docs/PERMISSIONS-APPROVALS.md`](docs/PERMISSIONS-APPROVALS.md)。
- **设置里查看账号额度（v1.2.2）**：连接与设置面板显示当前 DeepSeek 账号、充值余额、赠金余额、更新时间和刷新按钮，以及查询用量/充值链接；余额通过 DSH `deepseekAccount.getBalance()` / `getProfile()` 只读获取，沿用 DSH 的显示规则与登录状态，不向手机暴露凭证。详见 [`docs/QUOTA.md`](docs/QUOTA.md)。
- **切换模型与推理等级（v1.2.3）**：对话输入框上方的模型胶囊按提供方分组选择 DSH 模型；推理胶囊只列出当前模型公布的推理等级。桥接调用 DSH `modelController.catalog()` 与 `sessionController.selectModel()`；选择对当前会话从下一次请求生效，并由 DSH 同时保存为默认值。详见 [`docs/MODEL-SELECTION.md`](docs/MODEL-SELECTION.md)。
- **扫码连接与配对码输入修复（v1.2.5）**：原生配对页新增“扫码连接”，Android（相机 + 随包 ZXing core）与 iOS（AVFoundation 二维码输出）均可扫描电脑配对中心的二维码并自动配对；浏览器/旧 App 隐藏按钮。配对码输入不再在 `input`/输入法 composition 中回写 value，只在 composition 结束或失焦时整理，移除 OTP autofill；修复一次按键出现两个字母。详见 [`docs/PAIRING.md`](docs/PAIRING.md)。
- **手机回答 DSH 提问（v1.2.6，v1.2.7 来源路由）**：`ask_user_question` 的普通提问按当前回合消息来源路由；手机发送的消息 → 输入框上方出现「DSH 想问你」卡片，支持单选/多选/其他文字、一题或多题批次与提交，手机未答会一直保留；电脑本地消息 → 只在电脑显示，不进手机队列。没有 20 秒宽限/桌面回退。详见 [`docs/QUESTIONS.md`](docs/QUESTIONS.md)。
- **实时执行进度（v1.2.8）**：运行期间手机显示可展开的工具活动卡片：语义标题、命令/路径/搜索摘要、运行状态与耗时、输出首行及可展开预览；结束后保留折叠的「本轮处理记录」。不显示隐藏推理正文，敏感凭据样式脱敏。详见 [`docs/ACTIVITY.md`](docs/ACTIVITY.md)。
- **不显示已归档会话（v1.2.9）**：手机列表读取 DSH `workspaceRegistry.archivedSessionIds` 过滤已归档会话，`?all=1` 也不返回；监听归档/取消归档事件即时刷新手机列表，`total` 为过滤后的可见数量。详见 [`docs/ARCHIVED.md`](docs/ARCHIVED.md)。
- **手机语音输入（v1.2.10）**：输入框旁麦克风按钮；Android 用系统 `RecognizerIntent`、iOS 用 `SFSpeechRecognizer` + `AVAudioEngine` 原生实时转写、手机浏览器用 Web Speech API 回退；识别文字填入输入框（不自动发送），可继续编辑。详见 [`docs/VOICE.md`](docs/VOICE.md)。
- **语音输入自动标点（v1.2.11）**：iOS 16+ `addsPunctuation`、Android 13+ `EXTRA_ENABLE_FORMATTING` 原生加标点；无标点的中文结果由网页层保守补逗号与句末标点，已有标点/英文/URL 不改。详见 [`docs/VOICE.md`](docs/VOICE.md)。
- **发消息**：将消息写入真实 DSH `session/prompt`（由 DSH 继续按自己的权限和模型设置执行）；支持排队 / 立即插话；失败时把内容放回输入框；草稿按会话保存在本机。
- **实时更新**：桥接通过 SSE 通知会话状态和消息变化；SSE 不可用时自动退回轮询。
- **停止与新建**：停止当前回复、按项目新建会话。
- **公网（FRP）远程**：当前已部署 `https://fdx.flyingfry.cc/dsh-pocket`（现有 Nginx 路径前缀 → frps 8900 → fnOS frpc → 电脑 47821）；配对中心默认生成公网二维码/深链，支持带路径前缀的公网 URL。`https2http` 模板与重建指南见 [`deploy/frp/`](deploy/frp/)。
- **子智能体可见性（v1.2.12，DSH 0.4.0-rc.1）**：手机列表为父会话汇总子智能体运行数并显示徽章；主会话详情返回 `subagents`（标签、状态、当前工具/步骤/progress、最近活动），聊天页出现可展开的「子智能体正在工作」卡片；子会话事件通知父会话并保持快速刷新。详见 [`docs/SUBAGENTS.md`](docs/SUBAGENTS.md)。
- **OSS 分发与软件源**：v1.2.12 已发布到 `fryappstore/dsh-pocket/`，提供统一 `software-source.json`（第三方 App 源）、`ios-latest.json`、`android-latest.json`、iOS `.ipa.bin` / ZIP、Android `.apk.zip`、图标与截图。
- **双监听安全隔离**：公网端口 47821 没有管理路由；管理端口 47822 只监听本机回环，并校验回环 Host、写操作要求 `X-DSHP-Admin`、无 CORS。
- **配对与令牌**：10 分钟一次性配对码、每设备独立令牌（仅存哈希）、可随时撤销设备；管理写请求拒绝跨站与 DNS rebinding Host。
- **双形态手机端**：Android APK（原生 WebView 外壳 + 深链 + 硬件返回/剪贴板桥）与 iOS 原生 WKWebView 客户端、手机浏览器版。
- **iOS 自动构建**：Swift + WKWebView，GitHub Actions 在 macOS 上生成 Xcode 工程、编译并打包**无签名 IPA**（artifact，以及 `ios-v*` 标签的 GitHub Release）。

### v1.1 已知限制

- **附件与审批范围**：v1.1.5 支持从手机上传图片和文件（上限与类型见 [`docs/UPLOADS.md`](docs/UPLOADS.md)）；语音录制、从相册一次选择超大批次等仍受系统/DSH 限制。v1.2.0 起工具权限审批可在手机处理；DSH 的提问弹窗（`user-questions`）和权限默认设置仍暂未接入手机。
- **不显示模型思维链和工具输出**：只展示真人用户消息与助手最终正文；运行中会显示“正在思考 / 正在使用工具 · 名称”。
- **公网入口依赖现有网关**：当前复用 `fdx.flyingfry.cc` 的 Nginx + frps + fnOS frpc（电脑 `192.168.31.199` 需保持在局域网内且 IP 不变）；电脑必须开机、DSH 与 fnOS frpc 正常运行。没有推送通知或远程唤醒。若电脑 IP 变化，需要更新 fnOS frpc 的 `localIP`（建议在路由器给电脑固定 DHCP 地址）。
- **iOS IPA 未签名**：供自签/侧载使用，不能像 App Store 应用一样直接安装；本次在 Windows 上完成 Actions 构建与静态验包，没有实体 iPhone 做安装实测。
- **未上架官方 App Store**：只有未签名 IPA 和第三方软件源；没有 App Store Connect 记录或官方 App Store 安装 JSON。
- **列表范围**：隐藏空白会话与 subagent 子会话（可在桥接 API 加 `?all=1` 查看）；最多展示 400 条。
- **传输安全**：局域网 HTTP 只用于可信 Wi-Fi；**公网访问必须 HTTPS（FRP `https2http` 或其它 HTTPS 终止）**，不要把明文 47821 或管理端口 47822 暴露到公网。

## 文件说明

| 路径 | 内容 |
|---|---|
| [`deploy/frp/README.md`](deploy/frp/README.md) | FRP `https2http` 公网部署、验证与排查指南 |
| [`deploy/frp/frpc.toml.example`](deploy/frp/frpc.toml.example) | 电脑 frpc 的 HTTPS 代理配置模板 |
| [`deploy/frp/frps-snippet.toml`](deploy/frp/frps-snippet.toml) | 服务器 frps 的 `vhostHTTPSPort` 配置片段 |
| [`deploy/oss/README.md`](deploy/oss/README.md) | OSS 分发布局、第三方软件源 JSON、校验与发版说明 |
| [`deploy/oss/icon-512.png`](deploy/oss/icon-512.png) | 软件源图标（512×512 PNG） |
| [`deploy/oss/build_oss_release.py`](deploy/oss/build_oss_release.py) | 生成 OSS 上传目录：ZIP / `.ipa.bin` / 哈希 / `software-source.json` / feeds |
| [`deploy/oss/verify_oss_release.py`](deploy/oss/verify_oss_release.py) | 从公网回读 OSS 文件并校验 JSON、大小、SHA-256、ZIP 内容与版本一致性 |
| [`.github/workflows/oss-release.yml`](.github/workflows/oss-release.yml) | GitHub Actions：校验已发布 IPA、构建 OSS 上传树、ossutil 上传并回读校验 |
| [`docs/HIG-REDESIGN.md`](docs/HIG-REDESIGN.md) | HIG 评审（改造前问题）、token/对比度数据、逐文件改动、验证与未在真机覆盖项 |
| [`docs/FILE-ACCESS.md`](docs/FILE-ACCESS.md) | 聊天文件卡片的识别规则、支持类型、授权模型、安全边界与限制 |
| [`docs/UPLOADS.md`](docs/UPLOADS.md) | 对话框上传图片/文件：操作、DSH 附件数据流、类型限制、安全边界、Android 文件选择器 |
| [`docs/PERMISSIONS-APPROVALS.md`](docs/PERMISSIONS-APPROVALS.md) | 当前会话权限预设、完全权限风险确认、按回合消息来源路由手机/本地审批、来源追踪实现与安全边界 |
| [`docs/QUOTA.md`](docs/QUOTA.md) | 设置内查看账号额度：界面、`deepseekAccount` 数据来源、API、状态与安全边界 |
| [`docs/MODEL-SELECTION.md`](docs/MODEL-SELECTION.md) | 模型与推理等级切换：界面、`modelController`/`sessionController.selectModel` 数据来源、API、版本门槛与限制 |
| [`docs/PAIRING.md`](docs/PAIRING.md) | 扫码连接（Android/iOS 原生相机与 ZXing/AVFoundation）和配对码“一键两字母”输入修复 |
| [`docs/QUESTIONS.md`](docs/QUESTIONS.md) | 手机回答 `ask_user_question` 提问：界面、`user-questions/request` 链路、答案校验、API、按来源路由与限制 |
| [`docs/ACTIVITY.md`](docs/ACTIVITY.md) | 手机实时执行进度：工具活动卡片、标题/输入/输出摘要、`progress` 数据模型、脱敏、限制与测试 |
| [`docs/ARCHIVED.md`](docs/ARCHIVED.md) | 已归档会话过滤：`workspaceRegistry.archivedSessionIds` 数据来源、列表/`all=1` 行为、实时刷新事件与范围 |
| [`docs/VOICE.md`](docs/VOICE.md) | 手机语音输入：Android `RecognizerIntent`、iOS `SFSpeechRecognizer` + `AVAudioEngine`、浏览器 Web Speech 回退、权限与限制 |
| [`docs/SUBAGENTS.md`](docs/SUBAGENTS.md) | DSH 0.4 子智能体可见性：`subagents.listDescendants`、子会话 `SessionAddress`、`subagents` 详情字段、手机卡片与刷新、测试与限制 |
| [`plugin/src/files.js`](plugin/src/files.js) | 本地文件引用解析、类型识别、MIME、256 MB 限制 |
| [`tools/check-contrast.mjs`](tools/check-contrast.mjs) | 从 CSS token 实测 42 组浅/深色文字对比度，低于 4.5:1 时失败退出 |
| [`tools/hig-audit.mjs`](tools/hig-audit.mjs) | HIG 移动视口审计：缩放、字号、44×44 触控、可访问名称、主题切换/持久化/跟随系统 |
| [`tools/set-public-url.ps1`](tools/set-public-url.ps1) | 把公网 HTTPS 地址写入桥接的 `public-url.txt`，刷新配对中心即可生成公网二维码 |
| [`dist/DSH-Pocket-Android-1.2.12.apk`](dist/DSH-Pocket-Android-1.2.12.apk) | 可直接安装的 Android 1.2.12 发布包（已签名） |
| [`dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa`](dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa) | iOS 1.2.12 无签名 IPA（arm64，由 GitHub Actions 构建） |
| [`tools/workspace-flow.mjs`](tools/workspace-flow.mjs) | 按工作区分组的移动视口流程测试：分组数据对照 API、折叠持久化、搜索/运行中筛选、无 JS/控制台错误 |
| [`ios/`](ios/) | iOS 原生工程源：`project.yml`（XcodeGen）、Swift 代码、Info.plist、AppIcon、共享手机界面 |
| [`.github/workflows/ios-unsigned.yml`](.github/workflows/ios-unsigned.yml) | GitHub Actions：macOS 上编译、打包、上传无签名 IPA，打 `ios-v*` 标签时创建 Release |
| [`plugin/`](plugin/) | DSH 本机桥接插件（`dsh-pocket-bridge`），同时包含手机网页源码和配对中心页面 |
| [`plugin/index.js`](plugin/index.js) | Cordis 入口：启动 HTTP/SSE 桥接并监听 DSH 会话事件 |
| [`plugin/src/bridge.js`](plugin/src/bridge.js) | 双监听 HTTP 服务、鉴权、配对、会话 API、预览缓存、SSE |
| [`plugin/src/normalize.js`](plugin/src/normalize.js) | 把 DSH 原始事件转成手机端安全的用户/助手消息模型 |
| [`plugin/public/`](plugin/public/) | 手机 Web 界面（`index.html` / `app.js` / `styles.css` / `markdown.js`）和配对中心 |
| [`android/`](android/) | Android 工程（纯 Android SDK，无第三方运行时依赖） |
| [`tools/tests/bridge.test.mjs`](tools/tests/bridge.test.mjs) | 20 项桥接 API/安全集成检查（不需要 DSH 在运行）；含已归档会话过滤、归档状态变化与取消归档恢复 |
| [`tools/tests/files.test.mjs`](tools/tests/files.test.mjs) | 文件引用解析、会话授权、401/403/404、字节完整性、响应头和穿越拦截（6 项） |
| [`tools/tests/uploads.test.mjs`](tools/tests/uploads.test.mjs) | 流式上传、receipt 发送、附件展示/签名 URL/读取授权、normalizer 保留附件元数据（8 项） |
| [`tools/tests/approvals.test.mjs`](tools/tests/approvals.test.mjs) | 权限预设切换、完全权限确认门槛、审批列表/鉴权、手机允许/拒绝、手机 requestId 前缀与回合来源追踪、手机来源超旧宽限仍只留手机且桌面应答者调用 0 次、本地来源直走桌面且不进手机队列、本地桌面不可用不回退手机、取消/子代理清理（9 项） |
| [`tools/tests/quota.test.mjs`](tools/tests/quota.test.mjs) | 账号额度端点鉴权/特性标志、钱包/资料/链接脱敏、余额失败、未登录/过期、服务缺失 503（5 项） |
| [`tools/tests/models.test.mjs`](tools/tests/models.test.mjs) | 模型目录/推理元数据/分组/失败项脱敏、切换调用、未知模型与不支持等级校验、服务缺失 503、摘要 `modelSelection`（7 项） |
| [`tools/tests/pairing.test.mjs`](tools/tests/pairing.test.mjs) | 配对码属性/不回写输入、composition/blur 整理、扫码按钮与配对流程接线、Android CAMERA/扫描 Activity/ZXing jar、iOS 相机权限与 bridge 方法（5 项） |
| [`tools/tests/questions.test.mjs`](tools/tests/questions.test.mjs) | user-questions 端点鉴权/特性、手机来源单选多选与 custom 覆盖/补充、非法答案 400、手机来源超旧宽限仍保留手机且不调用桌面、本地来源直走桌面且不进手机队列、本地 NO_PROVIDER 不回退手机、abort/子代理/intent 隔离（8 项） |
| [`tools/tests/activity.test.mjs`](tools/tests/activity.test.mjs) | 工具进度整理：语义标题/输入摘要/耗时/输出预览、ANSI/凭据脱敏、隐藏推理不泄漏、apply_patch 摘要、失败/截断、新回合重置、40 条上限与 omittedEarlier、thinking 回退（6 项） |
| [`tools/tests/voice.test.mjs`](tools/tests/voice.test.mjs) | 语音输入静态接线：麦克风按钮与监听样式、原生桥优先 + 浏览器 Web Speech 回退、插入草稿、Android `RecognizerIntent`/权限/等待/格式化标点、iOS Speech + AVAudioEngine + 两个权限说明 key + bridge case + `addsPunctuation`、中文无标点的连接词前逗号/句末标点兜底（6 项） |
| [`tools/tests/subagents.test.mjs`](tools/tests/subagents.test.mjs) | DSH 0.4 子智能体可见性：列表滚动汇总 running/total、父详情返回 label/activity/progress、子会话地址 `{kind:'subagent', parentSessionId, childSessionId, mode}`（含孙会话）、子历史失败/服务缺失容错、插件父子通知与手机 JS 接线（6 项） |
| [`tools/ui-flow.mjs`](tools/ui-flow.mjs) | 真实 DSH 的手机 Web 端到端流程（创建测试会话并真实发消息） |
| [`tools/file-access-flow.mjs`](tools/file-access-flow.mjs) | 隔离测试桥接的手机视口端到端：文件卡片、行高亮、Markdown/图片/外部文件/压缩包预览、原生分享参数 |
| [`tools/upload-flow.mjs`](tools/upload-flow.mjs) | 隔离测试桥接的手机视口端到端：回形针、图片缩略图、上传、receipt 入 prompt、发送后内联图片/文件、仅附件消息 |
| [`tools/permission-flow.mjs`](tools/permission-flow.mjs) | 隔离测试桥接的手机视口端到端：权限胶囊、三种模式、完全权限风险确认、手机来源允许/拒绝审批、本地来源不显示手机卡片、列表待审批入口 |
| [`tools/quota-flow.mjs`](tools/quota-flow.mjs) | 隔离测试桥接 + 模拟账号服务的手机视口端到端：设置里的额度卡片、余额/赠金格式、刷新、用量/充值链接、退出登录状态 |
| [`tools/model-flow.mjs`](tools/model-flow.mjs) | 隔离测试桥接 + 模拟模型服务的手机视口端到端：模型/推理胶囊、分组模型面板、切换模型更新默认推理、选择推理等级、刷新保持 |
| [`tools/file-flow.mjs`](tools/file-flow.mjs) | 按 Android 打包后的 `file://` 资源模式验证深链配对、会话、返回键、断开 |
| [`tools/pair-shot.mjs`](tools/pair-shot.mjs) | 配对中心渲染与刷新检查 |
| [`tools/path-prefix-flow.mjs`](tools/path-prefix-flow.mjs) | 本地反向代理模拟 `/dsh-pocket/` 路径前缀，验证带路径公网 URL、相对重定向、manifest scope 与手机界面 |
| [`tools/ios-bridge-flow.mjs`](tools/ios-bridge-flow.mjs) | 用 Promise 风格的 `window.DSHPocket` 模拟 iOS 原生桥，验证剪贴板配对与代码复制 |
| [`tools/verify-ios-ipa.py`](tools/verify-ios-ipa.py) | 校验 IPA 的 bundle、Info.plist、arm64 Mach-O、网页资源和“无签名”状态 |
| [`tools/make-app-icon.mjs`](tools/make-app-icon.mjs) | 从共享 SVG 生成 iOS 1024×1024 AppIcon |
| [`打开配对中心.cmd`](打开配对中心.cmd) | 读取桥接实际端口并打开本机配对中心（47822） |
| [`tools/build-apk.ps1`](tools/build-apk.ps1) | 离线可复现 Android 构建脚本 |
| [`screenshots/`](screenshots/) | 实机视口渲染截图 |

## 架构与安全边界

```text
手机（4G/5G，任意 Wi-Fi）                   手机（同一 Wi-Fi）
      │ https://<域名>                          │ http://<电脑局域网IP>:47821
      ▼                                              │
frps 公网服务器 :443 (vhostHTTPSPort)                │
      │ frp 控制隧道                                  │
      ▼                                              │
frpc + https2http（电脑端终止 TLS）                   │
      │ http://127.0.0.1:47821                       │
      ▼                                              ▼
DSH Pocket 公网 API 监听 0.0.0.0:47821（无管理路由）
      │  Cordis Host services
      ▼
DSH sessionController: list / events / state / prompt / cancel / create

本机电脑浏览器 ──► 127.0.0.1:47822（配对中心 /api/admin/*，绝不暴露）
```

桥接是 DSH 的 Host 插件，但**不代理** DSH 的任意远程接口。公网端口只暴露以下客户端能力：

| 方法 | 路径 | 作用 |
|---|---|---|
| `GET` | `/api/health` | 公共健康检查（不含密钥） |
| `POST` | `/api/pair` | 一次性配对码换设备令牌 |
| `GET` | `/api/sessions` | 可见会话列表（标题/项目/预览/运行状态） |
| `POST` | `/api/sessions` | 新建会话（可选 `cwd`） |
| `GET` | `/api/sessions/:id` | 会话摘要、状态、最近消息、活动；支持 `before` 向前翻页 |
| `POST` | `/api/sessions/:id/messages` | 发送文本消息；`mode: queue \| steer` |
| `POST` | `/api/sessions/:id/cancel` | 停止当前回复 |
| `GET` | `/api/events` | 变更信号 SSE（拿到信号后手机重新拉取） |
| `GET` | `/m/*` | 手机网页（配对后使用） |

管理面（`/pair`、`/api/admin/*`）在**另一个只监听 `127.0.0.1:47822` 的 HTTP 服务**上，并校验回环 socket 与回环 Host；写请求还要求 `X-DSHP-Admin: 1` 自定义头，不返回 CORS 头。公网端口 47821 上这些路径一律 404。配对码 10 分钟过期、使用一次即失效；默认每 IP 每分钟最多 8 次错误尝试（经 FRP 后全部来自回环，等同全局限速）。每台手机独立令牌，服务端只保存 SHA-256 摘要，可在配对中心单独撤销。

桥接状态位于 `%USERPROFILE%\.dsh\dsh-pocket\`：

- `state.json`：设备令牌摘要与最近消息预览缓存（预览仅为列表提示，每次插件激活会用当前规范化器重建）。
- `runtime.json`：公网端口 `port`、管理端口 `adminPort`、`pairUrl`/`adminPairUrl`、局域网地址与 `publicUrl`，供“打开配对中心”和适配脚本定位。
- `public-url.txt`：可选的公网 HTTPS 入口（由 `tools\set-public-url.ps1` 写入），由配对中心实时读取；也可在插件 `config.publicUrl` 或环境变量 `DSH_POCKET_PUBLIC_URL` 中提供。

模型工具仍按 DSH 当前会话的权限策略执行；手机端只负责把消息送入 DSH。不要把本应用当成远程安全隔离层。

Android 与 iOS 外壳共用 [`plugin/public/`](plugin/public/) 中的同一套手机 Web UI：Android 在 Gradle 构建时同步到 `assets/www`；iOS 在 Actions 中执行 `sh ios/sync-web.sh` 同步到 `DSHPocket/www`，再由 `project.yml` 以文件夹资源打包进 App。iOS 原生桥通过 `WKScriptMessageHandler` 提供异步剪贴板、设备名、原生确认/输入对话框；JS 中的 `window.DSHPocket` 桥已兼容同步（Android）和 Promise（iOS）两种返回。

## 构建与验证

本机已验证的环境：Windows、DSH `0.3.0-rc.5`、JDK 17、Android SDK 35 / build-tools 35.0.0、Gradle 8.9。

### 桥接 API 与安全边界检查（无需运行 DSH）

```powershell
node tools/tests/bridge.test.mjs
node tools/tests/files.test.mjs
node tools/tests/uploads.test.mjs
node tools/tests/approvals.test.mjs
node tools/tests/quota.test.mjs
node tools/tests/models.test.mjs
node tools/tests/pairing.test.mjs
node tools/tests/questions.test.mjs
node tools/tests/activity.test.mjs
node tools/tests/voice.test.mjs
node tools/tests/subagents.test.mjs
```

应分别输出 `20 checks passed`、`6 file access checks passed`、`8 upload/attachment checks passed`、`9 permission/approval checks passed`、`5 quota checks passed`、`7 model selection checks passed`、`5 pairing/scanner checks passed` 与 `8 user-question checks passed`、`6 activity/progress checks passed` 与 `6 voice input checks passed`、`6 subagent visibility checks passed`。前者覆盖双端口分离、公网端口无管理路由、回环管理端口、Host rebinding、CORS、公网 URL 与 `public-url.txt`、一次性配对、令牌撤销、历史分页、消息发送（phone requestId 带 `dshpocket-` 前缀）、取消、新会话和 SSE、已归档会话在默认与 `all=1` 列表中隐藏、归档集合变化即时生效与取消归档恢复；文件测试覆盖引用解析、锚点、授权范围、401/403/404、字节完整性、安全响应头与穿越拦截；上传测试覆盖流式字节、图片 MIME、体积上限、receipt → prompt 内容块解析、附件签名 URL/授权读取与 normalizer 元数据；审批测试覆盖权限预设切换、完全权限确认门槛、审批列表/鉴权、手机允许/拒绝、手机 requestId 前缀与 turn 来源追踪、手机来源超旧宽限仍只留手机且桌面应答者不调用、本地来源直走桌面且手机无待审批、本地不可用不回退手机、取消/子代理清理；额度测试覆盖鉴权/特性标志、钱包/资料/链接脱敏、余额失败、未登录/过期与账号服务缺失 503；模型测试覆盖目录分组/推理元数据/默认值与失败项脱敏、模型与推理等级切换调用、未知模型/不支持等级 400、模型服务缺失 503 以及摘要 `modelSelection` 清洗；配对测试检查输入框 OTP/大写属性移除、input 不回写、composition/blur 整理、原生扫码桥接和两端相机权限/解码实现文件；提问测试覆盖端点鉴权/特性、单选多选/custom/跳过、非法回答 400 且保持待答、手机来源超旧宽限仍保留手机且不调用桌面、本地来源直走桌面且不进手机队列、本地 NO_PROVIDER 不回退、abort 与子代理/intent 不泄漏手机待答；进度测试覆盖工具语义标题/输入摘要/耗时/输出预览、ANSI 与凭据脱敏、隐藏推理不泄漏、apply_patch 摘要、失败与超长截断、新回合重置、40 条上限与 thinking 回退；语音静态测试覆盖输入框旁语音按钮/监听样式、原生桥优先与浏览器 SpeechRecognition 回退、识别文字填入草稿、Android RecognizerIntent 与 180 秒等待（无 RECORD_AUDIO）、iOS Speech 授权/麦克风/AVAudioEngine/权限用途 key 与 bridge 接线，以及 iOS `addsPunctuation`、Android `EXTRA_ENABLE_FORMATTING` 与网页层标点兜底函数；子智能体测试覆盖列表 running/total 滚动汇总、父会话详情子智能体标签/工具活动/进度、子会话地址（含孙会话直接父 id）、子历史失败与服务缺失容错、插件父子通知和手机 UI 接线。

### 手机 Web 端到端（真实 DSH；会调用模型并创建测试会话）

保持 DSH 和桥接在线（管理端口 47822、公网端口 47821），然后执行：

```powershell
node tools/ui-flow.mjs
node tools/file-flow.mjs
node tools/pair-shot.mjs
node tools/ios-bridge-flow.mjs
node tools/path-prefix-flow.mjs
node tools/workspace-flow.mjs
node tools/check-contrast.mjs
node tools/hig-audit.mjs
node tools/file-access-flow.mjs
node tools/upload-flow.mjs
node tools/permission-flow.mjs
node tools/quota-flow.mjs
node tools/model-flow.mjs
```

`ui-flow.mjs` 会通过手机视口配对（读取 47822 的配对码，使用 47821 公网 API）、新建会话、发送“请只回复 pocket-ok”，并等待真实回复出现；它会在结束时撤销本次测试设备，但测试会话会保留在 DSH 中。

`file-flow.mjs` 使用与 Android APK 相同的 `plugin/public` 文件以 `file://` 加载，验证 `dshpocket://pair` 深链配对、打开真实会话、草稿按钮状态、Markdown、返回键和断开；该脚本在桌面 Edge 上通过 `--disable-web-security --allow-file-access-from-files` 模拟 WebView 对本地打包资源的访问许可。

`ios-bridge-flow.mjs` 用 Promise 返回值的模拟 `window.DSHPocket` 验证 iOS 原生桥契约：异步读取剪贴板自动配对、设备名显示，以及异步 `copyText`。它已在真实桥接与手机界面上通过，且同样会撤销测试设备。

`path-prefix-flow.mjs` 在本地起一个小反向代理模拟生产环境 `/dsh-pocket/` 前缀路径，验证带路径公网 URL 的配对、API、manifest 相对 scope、重定向和会话加载；它不影响真实网关上的其它应用路由。

`workspace-flow.mjs` 验证按工作区分组的真实移动视口流程（数据对照、折叠持久化、搜索与运行中筛选、无 JS/控制台错误）。`check-contrast.mjs` 对 CSS token 的 42 组浅/深色组合做精确对比度审计；`hig-audit.mjs` 在真实桥接上实测允许缩放、最小字号、所有按钮 44×44、可访问名称、主题切换/持久化与跟随系统，并生成深色设置/列表截图。HIG 改造的完整评审与取舍见 [`docs/HIG-REDESIGN.md`](docs/HIG-REDESIGN.md)。

`file-access-flow.mjs` 不占用生产端口，也不需要真实 DSH：它启动一个隔离的测试 Bridge 和临时文件，在手机视口验证文件卡片、44×44 触控与可访问名称、`#L` 行高亮、Markdown 文档、图片、外部引用文件、压缩包说明态、关闭后焦点回归，以及 iOS `shareFile` 原生分享桥收到的 URL/文件名/token；它不会读取或修改你的真实会话文件。

`upload-flow.mjs` 同样使用隔离测试 Bridge 与模拟 DSH `fileUploads`/`attachments`：在手机视口点选（注入）一个图片文件和一个文本文件，校验 44×44 附件按钮/移除按钮、缩略图、就绪状态、发送时 prompt 携带两个 receipt、模拟 DSH 返回的原生附件块显示为内联图片和文件卡片、应用内查看器以及无文字的仅附件消息；不会碰生产端口或真实 DSH 会话。

`permission-flow.mjs` 使用隔离测试 Bridge、模拟 `permissionPresets` 和真实桥接的审批 waterfall 处理：在手机视口切换三种权限、校验完全权限风险确认门槛、把会话来源设为 `phone` 后由 Node 侧产生审批并通过 SSE 推送到手机、点按允许/拒绝验证 Host Promise 结果，再把来源设为 `local` 验证桌面审批不会出现在手机，以及列表页待审批入口；不会碰生产端口或真实 DSH 会话。

`permission-flow.mjs` 还断言会话运行中时权限胶囊、“排队发送/立即插话”按钮与提示文字的中心在同一水平线、按顺序不重叠且不超出输入区，并保存截图 `22-composer-controls.png`。`quota-flow.mjs` 使用隔离测试 Bridge 和模拟账号服务在设置面板验证账号名/脱敏联系方式、充值余额、赠金余额、更新时间、查询用量/充值链接、44×44 刷新按钮、刷新后的余额更新、`<$0.01` 分位显示，以及未登录时隐藏余额与链接；两个脚本结束时都会撤销本次测试设备。

`model-flow.mjs` 使用隔离测试 Bridge、模拟 `modelController.catalog()` 与 `sessionController.selectModel()`，在手机视口验证模型/推理胶囊、按提供方分组的模型面板、当前标记、选择模型时只提交模型路由（由 DSH 应用新模型默认等级）、推理面板只列出当前模型公布的等级、选择推理时提交精确等级 ID，以及刷新后选择保持；并保存截图 `24-composer-model-row.png`、`25-model-picker.png`、`26-reasoning-picker.png`。

以上脚本需要 Edge 位于 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`，否则请改 `tools/cdp.mjs` 的 `EDGE` 常量。

### FRP 公网入口验证

当前公网入口 **<https://fdx.flyingfry.cc/dsh-pocket>** 已实际部署并验证。在公网执行：

```powershell
curl.exe -sS https://fdx.flyingfry.cc/dsh-pocket/api/health
# 200 {"ok":true,"version":"1.2.12","remoteAccess":true,...}
curl.exe -sS -o NUL -w "%{http_code}`n" https://fdx.flyingfry.cc/dsh-pocket/pair             # 404
curl.exe -sS -o NUL -w "%{http_code}`n" https://fdx.flyingfry.cc/dsh-pocket/api/admin/info   # 404
curl.exe -sS -o NUL -w "%{http_code}`n" https://fdx.flyingfry.cc/dsh-pocket/m/               # 200
curl.exe -sS -o NUL -w "%{http_code}`n" https://fdx.flyingfry.cc/api/trpc/ping               # 200（原有站点未受影响）
```

实测结果：公网健康检查返回 200，`/pair` 与 `/api/admin/info` 返回 404，手机界面 `/m/` 返回 200，原站点 `/api/trpc/ping` 仍为 200；独立外部请求 `https://fdx.flyingfry.cc/dsh-pocket/api/health` 也返回 200。直连 `http://47.97.161.115:8900/api/health` 超时（网关 iptables 仅允许回环访问 8900）。

端到端：把 `tools/ui-flow.mjs` 的 `DSH_POCKET_URL` 指向 `https://fdx.flyingfry.cc/dsh-pocket`、`DSH_POCKET_ADMIN_URL` 指向本机 `http://127.0.0.1:47822`，已实际走通 **公网配对 → 新建会话 → 发送“请只回复 pocket-ok” → 收到真实回复 `pocket-ok`**，无 JS/控制台错误；测试设备已撤销。`tools/path-prefix-flow.mjs` 的本地等价路径测试也通过。

当前 `/dsh-pocket/` 路径的反向代理配置由现有网关承载：`fdx.flyingfry.cc` 443（Nginx TLS）→ `127.0.0.1:8900`（frps remotePort）→ fnOS frpc → `192.168.31.199:47821`。具体部署和回滚记录见 [`deploy/frp/README.md`](deploy/frp/README.md)。

### iOS 无签名 IPA（GitHub Actions）

[`.github/workflows/ios-unsigned.yml`](.github/workflows/ios-unsigned.yml) 在 `push main`、`pull_request`、手动 `workflow_dispatch` 和 `ios-v*` 标签时运行：

1. `actions/checkout@v4` 检出代码；
2. `sh ios/sync-web.sh` 同步共享手机界面；
3. `brew install xcodegen` 并用 `project.yml` 生成 Xcode 工程；
4. 在 `macos-15`（Xcode 16.4）上用 `xcodebuild -sdk iphoneos CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO` 构建 arm64 `.app`；
5. 断言没有 `_CodeSignature`，打包为 `dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa`，用 `actions/upload-artifact@v4` 上传 artifact `DSH-Pocket-iOS-unsigned`；
6. 推送 `ios-v*` 标签时用 `gh release create` 把 IPA 挂到 GitHub Release。

**1.2.12 验证记录（DSH 0.4 子智能体可见性）**：

- 现场检查：DSH 已升级到 **0.4.0-rc.1**（桥接仍为 1.2.11）。通过临时配对设备读取实机 `/api/sessions?all=1` 发现 47 个子智能体会话；主会话 `session-08009998…` 的 `state.running=false`，而子会话 `a54d015f…`（descriptor label「实现数据备份恢复 P0」）仍在运行、`running=true`。旧桥接读该子会话详情返回 HTTP 409 `session/agent-busy` / “subagent Sessions require their durable parent address”。探针设备已撤销。
- 适配：`subagents.listDescendants` 列后代并用新的 `{kind:'subagent', parentSessionId, childSessionId, mode}` 地址调 `controller.events` 取子会话 progress；列表新增 `subagentsRunning`/`subagentsTotal` 滚动汇总；手机列表徽章、头部子智能体状态、默认展开的「子智能体正在工作」卡片（标签/当前工具与输入/步骤/最近 6 条工具活动）与父会话事件刷新；详见 [`docs/SUBAGENTS.md`](docs/SUBAGENTS.md)。
- 后端/静态测试：`subagents.test.mjs` **6 subagent visibility checks passed**；全量回归 bridge 20、files 6、uploads 8、approvals 9、questions 8、activity 6、voice 6、quota 5、models 7、pairing 5、对比度 42/42 通过。
- `ios-v1.2.12` 标签的 [Release 构建 run 52113430322](https://github.com/locolocoer/dsh-bridge/actions/runs/52113430322) **成功**并创建 GitHub Release。Android APK 1.2.12 (versionCode 21) 构建成功：**314,819 字节**，SHA-256 `AF5F1AB0921E31FB97E544FFBCCFD2905C32027DB50653781650DD55B62CF1B0`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.12/DSH-Pocket-iOS-1.2.12-unsigned.ipa)：**467,204 字节，SHA-256 `C3701375DA22270C58CD97E08C22EA5623702BEBDEBA26188A697AF3FEE0308B`**。Bundle `cn.dsh.pocket` **1.2.12 (21)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.12` 标签的 [Publish OSS release run 52113779549](https://github.com/locolocoer/dsh-bridge/actions/runs/52113779549) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.12`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.12`、`build: 21`、Android versionCode `21`。
- 未覆盖：本轮无法在加载新桥接前直接验证 DSH 0.4 子会话地址的实际读取（已由源码与实机 409 证据确认，新桥接需 DSH 完全重启后生效）；手机端新卡片尚未自动化截图/真机确认。

**1.2.11 验证记录（语音输入自动标点）**：

- 用户反馈：v1.2.10 语音可以用但识别结果没有逗号。v1.2.11 在 iOS 16+ 开启 `SFSpeechAudioBufferRecognitionRequest.addsPunctuation = true`；Android API 33+ 传 `RecognizerIntent.EXTRA_ENABLE_FORMATTING = RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY`；同时对“完全无标点的中文结果”在网页层补常见连接词前逗号与句末 `。/？`，已有标点/英文/URL 保持不变。
- `voice.test.mjs`：**6 voice input checks passed**（新增原生标点开关静态断言与动态提取 `autoPunctuateVoiceText` 的 8 个用例）；全量回归 bridge 20、files 6、uploads 8、approvals 9、questions 8、activity 6、quota 5、models 7、pairing 5、对比度 42/42 通过。
- `ios-v1.2.11` 标签的 [Release 构建 run 51977615075](https://github.com/locolocoer/dsh-bridge/actions/runs/51977615075) **成功**并创建 GitHub Release。Android APK 1.2.11 (versionCode 20) 构建成功：**313,371 字节**，SHA-256 `5B7288B60539D6BB6E571684E9134E0D28749BBCFDDC9A4DACEF6E1FB040EC7C`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.11/DSH-Pocket-iOS-1.2.11-unsigned.ipa)：**465,750 字节，SHA-256 `5EF333D1DA0FB36BBD5FDA861CA8ABF170A2727967FD032F58B70225544D2B12`**。Bundle `cn.dsh.pocket` **1.2.11 (20)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.11` 标签的 [Publish OSS release run 51977853657](https://github.com/locolocoer/dsh-bridge/actions/runs/51977853657) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.11`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.11`、`build: 20`、Android versionCode `20`。
- 未覆盖：未能真机重新验证语音输入标点效果；原生标点依赖系统/识别器实现（iOS 需 16+，Android 需 13+ 且厂商支持），旧系统走启发式兜底，位置可能不完全符合语义。

**1.2.10 验证记录（手机语音输入）**：

- 用户希望手机端支持语音输入。v1.2.10 在输入框与发送按钮之间新增麦克风按钮：Android 原生调用系统 `RecognizerIntent.ACTION_RECOGNIZE_SPEECH`，iOS 原生新增 `VoiceInputViewController`（Speech + AVAudioEngine 实时转写，权限说明齐全），普通手机浏览器用 Web Speech API 回退；识别结果只填入输入框不自动发送。
- 静态/接线测试：`voice.test.mjs` **5 voice input checks passed**；全量回归 bridge 20、files 6、uploads 8、approvals 9、questions 8、activity 6、quota 5、models 7、pairing 5、对比度 42/42 通过。
- `ios-v1.2.10` 标签的 [Release 构建 run 51974312728](https://github.com/locolocoer/dsh-bridge/actions/runs/51974312728) **成功**（首次编译即通过，新增 `VoiceInputViewController.swift` 与权限 key 被 Xcode 工程收录）并创建 GitHub Release。Android APK 1.2.10 (versionCode 19) 构建成功：**312,511 字节**，SHA-256 `0EE0CB397B7A55E852931323DFB02701647A3EC77B58438170CE68C371A17EF1`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.10/DSH-Pocket-iOS-1.2.10-unsigned.ipa)：**464,403 字节，SHA-256 `9963905517242353D31673B8935822A789AE75467F19ADBF35AFD552BAA3D9A0`**。Bundle `cn.dsh.pocket` **1.2.10 (19)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.10` 标签的 [Publish OSS release run 51974643057](https://github.com/locolocoer/dsh-bridge/actions/runs/51974643057) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.10`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.10`、`build: 19`、Android versionCode `19`。
- 未覆盖：本轮未能运行 Edge 手机视口自动化，也未在真机上实际说一句话测试；需用户安装 v1.2.10 后在 Android/iOS 上验证麦克风权限、识别填入、编辑后发送、取消与空结果提示。

**1.2.9 验证记录（已归档会话不再显示）**：

- 用户要求：已归档的会话不要显示。桥接在 `GET /api/sessions` 按 `workspaceRegistry.archivedSessionIds` 过滤已归档会话（`?all=1` 也隐藏），`total` 改为过滤后的可见条数；插件监听 `workspace/session-archived` / `workspace/session-unarchiving` 事件通知手机刷新列表。
- 后端 `bridge.test.mjs`：**20 checks passed**——新增归档样例与模拟 `workspaceRegistry`，验证默认列表隐藏归档，`all=1` 仍隐藏归档，归档集合变化/取消归档后列表恢复、`total` 同步变化。
- 其余回归：files 6、uploads 8、approvals 9、questions 8、activity 6、quota 5、models 7、pairing 5、对比度 42/42 通过。
- `ios-v1.2.9` 标签的 [Release 构建 run 51939123408](https://github.com/locolocoer/dsh-bridge/actions/runs/51939123408) **成功**并创建 GitHub Release。Android APK 1.2.9 (versionCode 18) 构建成功：**310,299 字节**，SHA-256 `5AEF6692481286FFCFC5E663D7607D63E6810F7887C0FA484AD77CCAAB0C002E`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.9/DSH-Pocket-iOS-1.2.9-unsigned.ipa)：**451,483 字节，SHA-256 `2E983AC9030244031E1697DC4AA3FEA3A565D87265CDF1465DB48333FCD49008`**。Bundle `cn.dsh.pocket` **1.2.9 (18)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.9` 标签的 [Publish OSS release run 51939610476](https://github.com/locolocoer/dsh-bridge/actions/runs/51939610476) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.9`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.9`、`build: 18`、Android versionCode `18`。
- 未覆盖：本轮仍未能运行 Edge 手机视口自动化；归档事件驱动的列表刷新与手机端显示待用户更新重启后确认（单元测试覆盖桥接过滤逻辑，静态代码覆盖刷新监听）。

**1.2.8 验证记录（手机实时执行进度与工具可观测性）**：

- 用户反馈：发消息后手机端只能看到“在思考、调用工具”等笼统状态，可观测性不够。v1.2.8 新增 `progress` 工具活动时间线、手机端可展开的「DSH 正在执行 / 本轮处理记录」卡片（语义标题、输入摘要、状态、耗时、输出首行与可展开预览），不暴露隐藏 reasoning 正文。
- 后端测试：`activity.test.mjs` **6 activity/progress checks passed**；`bridge.test.mjs` **19 checks passed**（会话详情包含 progress 条目；仍断言 private chain / system-reminder 不泄漏）。其余单元/对比度回归：files 6、uploads 8、approvals 9、questions 8、quota 5、models 7、pairing 5、对比度 42/42。
- `ios-v1.2.8` 标签的 [Release 构建 run 51932636309](https://github.com/locolocoer/dsh-bridge/actions/runs/51932636309) **成功**并创建 GitHub Release。Android APK 1.2.8 (versionCode 17) 构建成功：**310,251 字节**，SHA-256 `F719D47E4F0F6F0FC206F0C93C3D73D646BBE38E37B051244BFFD1955F783290`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.8/DSH-Pocket-iOS-1.2.8-unsigned.ipa)：**451,434 字节，SHA-256 `841ED99A90A61999A2DB3AC3AFF858818993F3E8943A016DD0A3FBEB5A76A08B`**。Bundle `cn.dsh.pocket` **1.2.8 (17)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.8` 标签的 [Publish OSS release run 51933014280](https://github.com/locolocoer/dsh-bridge/actions/runs/51933014280) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.8`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.8`、`build: 17`、Android versionCode `17`。
- 未覆盖：本轮 DSH 沙箱仍未运行 Edge 手机视口自动化；新进度卡片前端（运行中展开、完成后折叠、输出预览展开）待用户更新重启后真机确认。

**1.2.7 验证记录（按消息来源路由审批与提问，取消 20 秒宽限）**：

- 用户要求：审批与 DSH 提问不再使用 20 秒宽限；手机发送的消息所产生的审批/选择只显示在手机，电脑本地发送的消息所产生的审批/选择只显示在本地。已删除两个 Host 应答者的宽限计时和 `next()` 回退分支，以及 `approvalPhoneGraceMs` 构造参数。
- 来源标记：桥接发出的手机 prompt `requestId` 统一为 `dshpocket-…`；`observeSessionEvent` 通过 `turn/start` / `user/message`（`source.rpcId` 前缀）/ `turn/end` 维护每会话当前回合来源。手机来源审批/提问进入各自 Map 并一直等待手机作答或取消；本地/未知来源立即交回原桌面应答者，不进入手机队列。
- 后端测试：`approvals.test.mjs` **9 permission/approval checks passed**（含 requestId 前缀与 turn 来源追踪、手机来源超过旧 20 秒宽限仍只在手机、本地来源只走桌面且手机无待批准、本地 `unavailable` 不回退手机）；`questions.test.mjs` **8 user-question checks passed**（含手机来源超旧宽限仍只留手机、本地来源只走桌面且不进手机队列、本地 `NO_PROVIDER` 不回退手机）；bridge 19、files 6、uploads 8、quota 5、models 7、pairing 5、对比度 42/42 通过。
- `ios-v1.2.7` 标签的 [Release 构建 run 51906126242](https://github.com/locolocoer/dsh-bridge/actions/runs/51906126242) **成功**并创建 GitHub Release。Android APK 1.2.7 (versionCode 16) 构建成功：**308,215 字节**，SHA-256 `6726BE05EA01B9A51351CC217DCC523E4B74EC1D71AEA8F719DE646B77C443AE`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.7/DSH-Pocket-iOS-1.2.7-unsigned.ipa)：**449,395 字节，SHA-256 `AE1492778574CC19A02790EC9F8ADE11E78B603A8C80989E542397691FB35E8A`**。Bundle `cn.dsh.pocket` **1.2.7 (16)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.7` 标签的 [Publish OSS release run 51906435486](https://github.com/locolocoer/dsh-bridge/actions/runs/51906435486) 全步骤成功（首次 OSS run 因发布树漏带 IPA 被取消，补交 IPA 后重新打标签成功）。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.7`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.7`、`build: 16`、Android versionCode `16`。
- 未覆盖：本轮 DSH 沙箱阻止 Node 启动 Edge，未重跑 `permission-flow.mjs`（已改为设置 `bridge.turnOrigins` 后测试手机/本地来源）；来源路由尚待用户在更新并重启后用手机消息与电脑消息真机验证。

**1.2.6 验证记录（手机回答 DSH 提问）**：

- 现场测试：在电脑端调用 `ask_user_question` 弹出一道带三个选项的问题，用户回答“手机上看不到（只在电脑上看到）”。确认此前只接入了审批，未接入 `user-questions/request`。v1.2.6 将普通 `ask_user_question` 提问接入手机。
- 后端 `tools/tests/questions.test.mjs`：**7 user-question checks passed**（端点/鉴权/特性、手机宽限内单选+多选且桌面应答者调用 0 次、custom 覆盖/补充、非法 label/缺题/多选单选/重复 id 400 且保持待答、宽限后撤回手机卡片并转交桌面且旧 ID 404、桌面 NO_PROVIDER 回到手机、abort/子代理/intent 隔离）。
- `ios-v1.2.6` 标签的 [Release 构建 run 51903141543](https://github.com/locolocoer/dsh-bridge/actions/runs/51903141543) **成功**并创建 GitHub Release。全量单元/静态回归通过：bridge 19、files 6、uploads 8、approvals 8、questions 7、quota 5、models 7、pairing 5、对比度 42/42。Android APK 1.2.6 (versionCode 15) 构建成功：**308,235 字节**，SHA-256 `585B6A02207C3D2D3B2CEA722E28B9612CE1D3B3A613BE077DB97C67E45B606A`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.6/DSH-Pocket-iOS-1.2.6-unsigned.ipa)：**449,413 字节，SHA-256 `274EF66F3273BC8492C5E6613242477277C5509481F36BAEA03B0D472B608FA0`**。Bundle `cn.dsh.pocket` **1.2.6 (15)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 未覆盖：本轮 DSH 沙箱阻止 Node 启动 Edge，未运行浏览器自动化；手机上的提问卡片（选项、多选、文字输入、提交）尚待用户真机验证。
- **OSS 发布**：`oss-v1.2.6` 标签的 [Publish OSS release run 51903498749](https://github.com/locolocoer/dsh-bridge/actions/runs/51903498749) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.6`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.6`、`build: 15`、Android versionCode `15`。

**1.2.5 验证记录（扫码连接与配对码输入修复）**：

- `ios-v1.2.5` 标签的 [Release 构建 run 51787296381](https://github.com/locolocoer/dsh-bridge/actions/runs/51787296381) **成功**（首次编译通过新的 Swift 原生扫码页面）并创建 GitHub Release。Android APK 1.2.5 (versionCode 14) 本地构建成功：**305,559 字节**，SHA-256 `725E11BD25299A1FD53BF28FCD2F2C6B020CBCA79C9E6BA7A5B97F6CBD7999CD`；新增 `CAMERA` 权限、非必需相机硬件、`QrScanActivity`（相机 + ZXing core）与随包 `zxing-core-3.5.3.jar`（Apache-2.0，607,650 字节，SHA-256 `8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82`）。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.5/DSH-Pocket-iOS-1.2.5-unsigned.ipa)：**446,749 字节，SHA-256 `F0A8BD49E1E9A8B8661157EDBB906D67809F40120B1A503E276C83AE89205E4E`**。Bundle `cn.dsh.pocket` **1.2.5 (14)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- `tools/tests/pairing.test.mjs` 静态接线测试：**5 pairing/scanner checks passed**（输入框 `autocomplete=off`/`autocapitalize=off`/maxlength 20；`input` 事件不再改写 value；存在 compositionstart/end 与 blur 整理；扫码按钮隐藏→原生能力检测→`scanPairCode()`→`applyPairLinkText()`；Android CAMERA/QrScanActivity/ZXing jar/bridge；iOS NSCameraUsageDescription/QR 元数据输出/scanPairCode bridge）。配对码输入“一次按键两个字母”的根因修复为不再在输入法组合期间回写输入框，并移除 OTP autofill 与强制大写，改为失焦/组合结束后整理。
- 已知未覆盖：本轮 DSH 沙箱阻止 Node 启动 Edge，未运行浏览器自动化；也没有实体 Android/iPhone 相机可测。iOS Actions 已编译打包通过、Android `build-apk.ps1` 已实际 dex/lint/打包通过，扫码相机与扫码后的自动配对仍待真机使用确认。
- **OSS 发布**：`oss-v1.2.5` 标签的 [Publish OSS release run 51787683005](https://github.com/locolocoer/dsh-bridge/actions/runs/51787683005) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.5`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.5`、`build: 14`、Android versionCode `14`。
- 其它回归：approvals.test 8 项及其余非浏览器测试（bridge/files/uploads/quota/models/对比度）通过。

**1.2.4 验证记录（手机优先审批，修复电脑弹窗残留）**：

- 真机排查：两次真实 `apply_patch` 提权审批中，手机点“允许”后 DSH 均记录了 `approval/asked` → `approval/decided outcome=allowed-once` 并继续执行；但电脑端弹窗仍留着，必须再点一次电脑才消失。第二次用 `/api/approvals` 每 120 ms 采样确认手机点后手机卡片确实消失；用户确认“手机点了就通过，但电脑弹窗还在，我后来才点电脑”。
- 根因：DSH `approval/request` 一旦经 Remote 转发给桌面 UI，桌面端会在本地保留 PendingApproval 直到它自己作答；其它应答者（手机）先返回 `allowed-once` 不会撤回那张卡片。桥接之前同时 `next()` 转发桌面，所以产生了残留。
- 修复：手机在宽限内作答时不再调用桌面应答者（桌面从未看到请求，也就没有残留弹窗）；默认宽限 20 秒（有手机 SSE 时），超时先撤回手机卡片再转交桌面，此后旧 ID 返回 404；桌面不可用则重新展示给手机。无手机 SSE 时宽限缩短为约 1.5 秒。
- 测试：`tools/tests/approvals.test.mjs` 更新为 **8 permission/approval checks passed**，新增“手机宽限内作答时桌面应答者调用次数为 0”和“宽限后手机卡片撤回、转交桌面、旧 ID 提交 404”两项。其余非浏览器测试（bridge/files/uploads/quota/models/对比度）回归通过。发布时 DSH 沙箱阻止 Node 子进程启动 Edge，`permission-flow` 的 UI 断言（含新增的自动转交提示）本轮没有重新运行；`docs/PERMISSIONS-APPROVALS.md` 已如实记录。
- `ios-v1.2.4` 标签的 [Release 构建 run 51785628142](https://github.com/locolocoer/dsh-bridge/actions/runs/51785628142) **成功**并创建 GitHub Release。Android APK 1.2.4 (versionCode 13) 本地构建成功：**74,139 字节**，SHA-256 `D8A7DF77451F96932675F66FD5DC482F2B056FC2970E33A1B28B0F82527D800E`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.4/DSH-Pocket-iOS-1.2.4-unsigned.ipa)：**433,578 字节，SHA-256 `1C5FBF663B5B70F00D2708828C524705B2419FBF918368BA743D3C34715DAF3C`**。Bundle `cn.dsh.pocket` **1.2.4 (13)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- **OSS 发布**：`oss-v1.2.4` 标签的 [Publish OSS release run 51786024745](https://github.com/locolocoer/dsh-bridge/actions/runs/51786024745) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.4`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.4`、`build: 13`、Android versionCode `13`。

**1.2.3 验证记录（模型与推理等级）**：

- `ios-v1.2.3` 标签的 [Release 构建 run 51777460269](https://github.com/locolocoer/dsh-bridge/actions/runs/51777460269) **成功**并创建 GitHub Release。Android APK 1.2.3 (versionCode 12) 本地构建成功：**74,055 字节**，SHA-256 `C08A0A84DCF715102E5D39A4E8D353DD852CC4AA8BC062128E7D8758D6BFD00D`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.3/DSH-Pocket-iOS-1.2.3-unsigned.ipa)：**433,484 字节，SHA-256 `868222158250896621D2E206E78D686CB0FC7626AC0295F2EBAC493607268187`**。Bundle `cn.dsh.pocket` **1.2.3 (12)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 后端 `tools/tests/models.test.mjs`：**7 model selection checks passed**；手机视口 `tools/model-flow.mjs`：**MODEL FLOW PASSED**（模型/推理胶囊 44×44 同一行、分组模型目录与说明、当前模型/等级标记、模型切换仅提交 provider/model、推理切换提交精确 effort id、刷新会话保持选择、无 JS/控制台错误）。
- 接口与数据来源：`GET /api/models` 读取 `modelController.catalog()`；`POST /api/sessions/:id/model` 先校验目录与推理等级，再调用 `sessionController.selectModel()`。目录仅转发展示/选择所需字段，不返回模型角标、提供方配置或凭证；`session.summary.modelSelection` 只暴露清洗后的 `next/lastUsed`。DSH 官方接口确认选择对当前会话从下一次请求生效并由 DSH 后台保存默认值。
- 全量回归：`bridge.test.mjs` 19 项、`files.test.mjs` 6 项、`uploads.test.mjs` 8 项、`approvals.test.mjs` 7 项、`quota.test.mjs` 5 项、`models.test.mjs` 7 项、`check-contrast` 42/42、`hig-audit`（实时桥接仍为 v1.2.2，旧版下模型胶囊按版本隐藏）、`upload-flow`、`file-access-flow`、`permission-flow`、`quota-flow`、`model-flow`、`workspace-flow`、`file-flow`、`ios-bridge-flow`、`path-prefix-flow` 全部通过。
- **OSS 发布**：`oss-v1.2.3` 标签的 [Publish OSS release run 51777731296](https://github.com/locolocoer/dsh-bridge/actions/runs/51777731296) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.3`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 20 张截图（含 `24-composer-model-row.png`、`25-model-picker.png`、`26-reasoning-picker.png`）全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.3`、`build: 12`、Android versionCode `12`。

**1.2.2 验证记录（设置内查看额度）**：

- `ios-v1.2.2` 标签的 [Release 构建 run 51770989094](https://github.com/locolocoer/dsh-bridge/actions/runs/51770989094) **成功**并创建 GitHub Release。Android APK 1.2.2 (versionCode 11) 本地构建成功：**70,763 字节**，SHA-256 `28644F31E49807D4842D73BE37F9E5BA9BC1FFA9A3B12D98B7DE80E30187AB44`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.2/DSH-Pocket-iOS-1.2.2-unsigned.ipa)：**430,200 字节，SHA-256 `AE5F860C885A8746E75B387A0ADC9B3BC4B5E76C48612F02C69F98552BCCDC84`**。Bundle `cn.dsh.pocket` **1.2.2 (11)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- `tools/tests/quota.test.mjs`：**5 quota checks passed**；`tools/quota-flow.mjs`：**QUOTA FLOW PASSED**（模拟账号服务下的手机视口：账号名/脱敏联系方式、充值/赠金余额格式、更新时间、用量/充值链接、44×44 刷新、刷新后更新、`<$0.01`、未登录状态隐藏余额与链接、无 JS/控制台错误）。
- 全量回归：`bridge.test.mjs` 19 项、`files.test.mjs` 6 项、`uploads.test.mjs` 8 项、`approvals.test.mjs` 7 项、`quota.test.mjs` 5 项、`check-contrast` 42/42、`hig-audit`、`upload-flow`、`file-access-flow`、`permission-flow`、`quota-flow`、`workspace-flow`、`file-flow`、`ios-bridge-flow`、`path-prefix-flow` 全部通过；`permission-flow` 重新验证权限胶囊、“排队发送”与提示同一行并生成截图 `22-composer-controls.png`，设置额度截图 `23-quota-settings.png` 已加入 OSS。
- 额度只读接口 `GET /api/account/quota` 通过 Host `deepseekAccount.getState/getProfile/getBalance` 读取；不向手机返回 token/cookie/原始平台响应；未登录或凭证失效不查询余额；桥接 `< 1.2.2` 时手机显示“需要重启并更新 DSH”，不会发新接口请求。
- **OSS 发布**：`oss-v1.2.2` 标签的 [Publish OSS release run 51771290437](https://github.com/locolocoer/dsh-bridge/actions/runs/51771290437) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.2`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 17 张截图（含 `22-composer-controls.png`、`23-quota-settings.png`）全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.2`、`build: 11`、Android versionCode `11`。

**1.2.1 验证记录**：

- `ios-v1.2.1` 标签的 [Release 构建 run 51767366890](https://github.com/locolocoer/dsh-bridge/actions/runs/51767366890) 与 `main` 构建 [51767363628](https://github.com/locolocoer/dsh-bridge/actions/runs/51767363628) **成功**并创建 GitHub Release。Android APK 1.2.1 (versionCode 10) 本地构建成功：**68,511 字节**，SHA-256 `BBAB0D4498B0034F4A79117A0F99CDE777E0C90D7A85EA837855BD4E63B1286A`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.1/DSH-Pocket-iOS-1.2.1-unsigned.ipa)：**427,947 字节，SHA-256 `C8FBAA12B2D9A1FEE852B246E9905F0648195E98E5603933673D8A5AAFA1560D`**。Bundle `cn.dsh.pocket` **1.2.1 (10)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 布局修正：权限胶囊、发送方式切换与提示文字合并到同一个不换行 flex 行，提示改为“回复运行中”并支持窄屏省略；HTML 结构、JS 语法、`bridge.test.mjs` 19 项、`files.test.mjs` 6 项、`uploads.test.mjs` 8 项、`approvals.test.mjs` 7 项与对比度 42/42 回归通过。后续在放开沙箱的同一环境重新运行 `permission-flow.mjs` 通过，新增断言验证三者中心同一水平线、按顺序不重叠、不超出输入区，并生成截图 `22-composer-controls.png`。
- **OSS 发布**：`oss-v1.2.1` 标签的 [Publish OSS release run 51767859985](https://github.com/locolocoer/dsh-bridge/actions/runs/51767859985) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.1`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 15 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.1`、`build: 10`、Android versionCode `10`。

**1.2.0 验证记录（权限与审批）**：

- `ios-v1.2.0` 标签的 [Release 构建 run 51761769402](https://github.com/locolocoer/dsh-bridge/actions/runs/51761769402) 与 `main` 构建 [51761765891](https://github.com/locolocoer/dsh-bridge/actions/runs/51761765891) **成功**并创建 GitHub Release。Android APK 1.2.0 (versionCode 9) 本地构建成功：**68,443 字节**，SHA-256 `AA1EF82DAD899EA3CF38995170577D4BC8DA5FC4460D11E49B2DD2D344EC9BD1`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.2.0/DSH-Pocket-iOS-1.2.0-unsigned.ipa)：**427,879 字节，SHA-256 `4C4AF2F5A182D0EC95D75CEACF5104B6A2C6EC22FC34A27145A262E21C68863D`**。Bundle `cn.dsh.pocket` **1.2.0 (9)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 权限/审批测试：`tools/tests/approvals.test.mjs` **7 项通过**；`tools/permission-flow.mjs` **通过**（权限胶囊 44×44、三种模式、当前模式标记、完全权限必须勾选风险确认、手机允许/拒绝审批、桌面先答时手机卡片消失、列表页待审批入口、无 JS/控制台错误）；`hig-audit`（旧版实时桥接，新控件按版本隐藏）PASS、对比度 42/42。
- 其它回归：`uploads.test.mjs` 8 项、`upload-flow`、`files.test.mjs` 6 项、`file-access-flow`、`bridge.test.mjs` 19 项、`workspace-flow`、`ui-flow`、`file-flow`、`ios-bridge-flow`、`path-prefix-flow` 全部通过。
- **OSS 发布**：`oss-v1.2.0` 标签的 [Publish OSS release run 51762042987](https://github.com/locolocoer/dsh-bridge/actions/runs/51762042987) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.2.0`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 15 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.2.0`、`build: 9`、Android versionCode `9`。

**1.1.6 验证记录（上传错误修复）**：

- `ios-v1.1.6` 标签的 [Release 构建 run 51757363269](https://github.com/locolocoer/dsh-bridge/actions/runs/51757363269) 与 `main` 构建 [51757359629](https://github.com/locolocoer/dsh-bridge/actions/runs/51757359629) **成功**并创建 GitHub Release。Android APK 1.1.6 (versionCode 8) 本地构建成功：**62,899 字节**，SHA-256 `5D53FBEF61A2851B6E5B042B4393D5B05DBDA109D41CA71514BA497F61B7251C`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.1.6/DSH-Pocket-iOS-1.1.6-unsigned.ipa)：**422,400 字节，SHA-256 `B613D2CA843D2638D67E3A8EDE6F70390AE20E81658F26443ED76CDE69D9184D`**。Bundle `cn.dsh.pocket` **1.1.6 (8)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 上传修复回归：`tools/upload-flow.mjs` 新增“上传被拒绝时退出 99% 状态、显示点按重试、发送按钮保持禁用”的端到端断言并通过；`uploads.test.mjs` 8 项通过。现场复现：旧 live 桥接 v1.1.1 的 `/uploads` 返回 404 时，v1.1.5 前端确实停在“上传中… 99%”；v1.1.6 前端会变为“上传失败 · 点按重试”并提示电脑端 DSH 需完全退出重开。
- 其他回归（文件访问 6 项、`file-access-flow`、HIG 对比度 42/42、`hig-audit` 等）沿用 v1.1.5 通过的版本；本次前端改动仅涉及上传 XHR 的错误回调与提示文案。
- **OSS 发布**：`oss-v1.1.6` 标签的 [Publish OSS release run 51757875103](https://github.com/locolocoer/dsh-bridge/actions/runs/51757875103) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.1.6`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 12 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.1.6`、`build: 8`、Android versionCode `8`。

**1.1.5 验证记录（手机上传图片/文件）**：

- `ios-v1.1.5` 标签的 [Release 构建 run 51754196081](https://github.com/locolocoer/dsh-bridge/actions/runs/51754196081) 与 `main` 构建 [51754196044](https://github.com/locolocoer/dsh-bridge/actions/runs/51754196044) 均**成功**并创建 GitHub Release。Android APK 1.1.5 (versionCode 7) 本地构建成功（含 `onShowFileChooser` 文件选择器）：**62,803 字节**，SHA-256 `B5114718D5E74AC7C54DC292012B39362AF94341DB59262C48E8BE15E0980D44`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.1.5/DSH-Pocket-iOS-1.1.5-unsigned.ipa)：**422,306 字节，SHA-256 `622F406277D144EE5065C0E1CD8D7A1AABAFA38C6D9B9CCDC8DEEA9381DF0675`**。Bundle `cn.dsh.pocket` **1.1.5 (7)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 上传后端测试：`tools/tests/uploads.test.mjs` **8 项通过**；手机视口端到端：`tools/upload-flow.mjs` **通过**（回形针 44×44、附件缩略图/移除按钮 44×44、上传进度/就绪、prompt 携带 2 个 receipt、发送后内联图片与文件卡片、应用内查看器、无文字仅附件消息、无 JS/控制台错误）。
- 文件访问与 HIG 回归：`files.test.mjs` 6 项通过、`file-access-flow.mjs` 通过、`check-contrast.mjs` 42/42、`hig-audit.mjs` PASS、`workspace-flow.mjs`、`ui-flow.mjs`、`file-flow.mjs`、`ios-bridge-flow.mjs`、`path-prefix-flow.mjs` 与 19 项桥接测试全部通过。
- **OSS 发布**：`oss-v1.1.5` 标签的 [Publish OSS release run 51754440897](https://github.com/locolocoer/dsh-bridge/actions/runs/51754440897) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.1.5`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 12 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.1.5`、`build: 7`、Android versionCode `7`。

**1.1.4 验证记录（聊天文件访问）**：

- `ios-v1.1.4` 标签的 [Release 构建 run 51729191004](https://github.com/locolocoer/dsh-bridge/actions/runs/51729191004) 与 `main` 构建 [51729190571](https://github.com/locolocoer/dsh-bridge/actions/runs/51729190571) 均**成功**并创建 GitHub Release；iOS 原生 Swift 壳（含 `shareFile` 系统分享桥）编译通过。Android APK 1.1.4 (versionCode 6) 本地构建成功，**55,859 字节**，SHA-256 `173A876D79AB30D1DE93D7948D5F0F3245562B92308E810009958437AC0B7E91`。
- 官方 [GitHub Release IPA](https://github.com/locolocoer/dsh-bridge/releases/download/ios-v1.1.4/DSH-Pocket-iOS-1.1.4-unsigned.ipa)：**416,111 字节，SHA-256 `C8766DCEC1B07703FDC50C3ADA544AD36908D20F5E0E1A5BEA7CDF713B54F1C5`**。Bundle `cn.dsh.pocket` **1.1.4 (6)**、arm64、无签名，`verify-ios-ipa.py` 全部通过。
- 文件访问测试：`tools/tests/files.test.mjs` **6 项通过**（解析/行锚点、会话授权范围、令牌、流响应头、二进制/带空格路径完整性、穿越拦截）；`tools/file-access-flow.mjs` 在隔离测试桥接的手机视口通过——文件卡片 5 个、44×44 触控与可访问名称、Markdown 链接不再显示为原始字符串、行高亮、Markdown/图片/外部引用/压缩包预览态、关闭回焦、iOS `shareFile` 参数（URL/文件名/token）均验证，无 JS/控制台错误。
- HIG 回归：`check-contrast.mjs` 42/42 通过；`hig-audit.mjs` PASS；`workspace-flow.mjs`、`ui-flow.mjs`、`file-flow.mjs`、`ios-bridge-flow.mjs`、`path-prefix-flow.mjs` 与桥接 19 项单元测试通过。
- **OSS 发布**：`oss-v1.1.4` 标签的 [Publish OSS release run 51729391365](https://github.com/locolocoer/dsh-bridge/actions/runs/51729391365) 全步骤成功。本地运行 `deploy/oss/verify_oss_release.py --version 1.1.4`：统一软件源、iOS/Android feeds、ZIP 包装、IPA `.ipa.bin`、图标和 9 张截图全部通过公网回读校验；`software-source.json` 当前 `latestVersion: 1.1.4`、`build: 6`、Android versionCode `6`。

本地校验 IPA：

```powershell
python tools/verify-ios-ipa.py dist/DSH-Pocket-iOS-1.2.12-unsigned.ipa
```

### 重新构建 APK

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-apk.ps1
```

构建脚本会自动使用本工作区的 `..\jdk17\jdk-17.0.2`、`..\android-sdk`、`..\.android-build\gradle-home` 与 Gradle 8.9，并离线构建。若要重新生成签名密钥：

```powershell
keytool -genkeypair -keystore android\dsh-pocket-release.jks -alias dsh-pocket ^
  -keyalg RSA -keysize 2048 -validity 10000 -storepass dshpocket2026 -keypass dshpocket2026 ^
  -dname "CN=DSH Pocket, OU=Local, O=DSH Pocket, L=Local, ST=Local, C=CN"
```

> 工作区的完整交付包带了一份本地自签名 Android 发布密钥，方便直接安装与更新；公开 GitHub 仓库**不包含** `android/keystore.properties` 和 `.jks`。从 GitHub 克隆后，请参考 [`android/keystore.properties.example`](android/keystore.properties.example) 生成并填写你自己的密钥。不要把签名私钥提交到公开仓库或用于公开商店发布。

iOS 不依赖任何签名证书即可构建和产出无签名 IPA；不需要配置 Apple Developer Secrets。

APK 内容：应用 ID `cn.dsh.pocket`，版本 `1.2.12` (21)，`minSdk 26`，`targetSdk 34`，申请 `INTERNET`、`ACCESS_NETWORK_STATE` 与仅用于扫码配对的 `CAMERA`。相机硬件标记为非必需；`QrScanActivity` 不导出。语音输入通过系统 `RecognizerIntent` 完成，不新增 `RECORD_AUDIO` 权限。APK 的 Web 资源由 Gradle `syncWebAssets` 任务从 `plugin/public` 同步（只打包 `index.html`、`app.js`、`styles.css`、`markdown.js`、`icon.svg`、`manifest.webmanifest`），不会把配对中心的管理页面打包进手机；另打包 Apache-2.0 的 ZXing core 3.5.3 jar。

### 安装后的桥接插件

插件以本地目录 bundle 方式安装在当前 DSH Desktop profile 的 `package.json` 与组合层中；`plugin/` 是这个本地包的源目录。修改 `plugin/` 后重新让 DSH 重载该插件即可生效（`plugin/index.js`、`plugin/src/*` 变更需要重载；`plugin/public/*` 是每次请求实时读取，会立刻生效）。

## 故障排查

- **手机连不上 / “配对码不正确或已过期”**
  1. 确认 DSH 和桥接正常：电脑访问 `http://127.0.0.1:47821/api/health` 应返回 `"ok": true`；配对中心在 `http://127.0.0.1:47822/pair`。
  2. 同一 Wi-Fi 直连时：确认不是“访客网络”或 AP 隔离，并在 Windows 防火墙允许 DeepSeek Harness 的专用网络入站（TCP 47821）。
  3. 外网经 FRP 时：先看 [`deploy/frp/README.md`](deploy/frp/README.md) 的验证步骤；`https://<域名>/api/health` 必须正常，`/pair` 和 `/api/admin/info` 必须返回 404。如果显示 404/no route，检查域名解析、frps `vhostHTTPSPort`、frpc 是否在线和 `customDomains`。
  4. 检查配对中心下拉框是否选中“公网 · 域名”而不是局域网；旧设备重新配对。
  5. 配对码每 10 分钟或每次使用后自动换新，以电脑页面上当前显示为准。
- **公网访问返回 502 / 无法连接本地服务**
  frpc 的 `localAddr` 端口不是桥接实际公网端口。看 `%USERPROFILE%\.dsh\dsh-pocket\runtime.json` 的 `port`（默认 47821），不要填成 47822。
- **FRP 证书错误**
  `crtPath`/`keyPath` 指向电脑上的证书文件，域名 SAN 必须匹配，证书链用 fullchain，私钥匹配。不要用 frp 旧版 ini 语法套 TOML 配置；frp 太旧时升级到 v0.52+。
- **扫二维码没有打开 App**
  在 App 里手动填电脑地址和配对码，或复制二维码下方的配对链接后在 App 首页点“粘贴配对链接”。部分相机/扫码软件不会跟随自定义 `dshpocket://` 链接。
- **iOS IPA 装不上 / 提示未签名**
  这是预期的：交付物是**无签名 IPA**，需要先用 Sideloadly、AltStore 或 Xcode 以你的 Apple ID/证书重签。免费账号的签名通常 7 天后需要重新签名。
- **iOS App 连不上电脑**
  首次在局域网配对或访问本地地址时允许“本地网络”权限；若曾拒绝，请到 iOS 设置 → 隐私与安全性 → 本地网络里为 DSH Pocket 打开。若系统阻止了粘贴，在读取剪贴板时点“允许粘贴”，或改为手动输入电脑地址和配对码。
- **显示“与电脑的连接中断”**
  确认电脑没有睡眠、DSH 和 frpc（如走公网）仍在运行；点横幅的“重试”。如果换了 Wi-Fi、电脑 IP 变化或公网域名/证书有变化，请在 App 设置里断开连接，重新用新地址配对或导入新配对链接。
- **发送后一直“DSH 正在思考”**
  在电脑 DSH 窗口查看该会话是否在等待权限审批或提问；手机端无法回答这些弹窗。模型/账号错误也会先在电脑 DSH 中表现为错误，手机端可能只看到运行结束或超时。
- **电脑重启后**
  桥接插件随 DSH 自动启动，已配对设备会保留；frpc 也需要设置为开机自启（例如 Windows 服务/任务计划），否则外网无法访问。如果端口改变，用 `打开配对中心.cmd` 打开新端口，并相应更新 frpc 的 `localAddr`。
- **我还能用旧的局域网 URL 吗？**
  可以；配对中心的地址下拉框保留局域网地址。但 App 保存的是配对当时选定的地址：**在电脑旁用“公网”地址配对，出门可直接用；用局域网地址配对，只能在家同一 Wi-Fi 用**。需要两种都随时可用时，目前要分别配对，或断开后重新用目标地址配对。

## 卸载

1. 在配对中心移除所有已配对设备（或先在手机 App 设置里断开）。
2. 在 DSH 的“插件”里禁用/移除 `DSH Pocket 手机桥接`。
3. 关闭 DSH 后可删除 `%USERPROFILE%\.dsh\dsh-pocket`（只含配对/预览/端口运行时信息）。
4. 在手机上卸载 DSH Pocket。
5. 停掉电脑上的 frpc，并从 frps 配置中删除 `dsh-pocket-https` 代理。
