# DSH Pocket

**把 DSH 放进口袋。** 一个连接你本机 DeepSeek Harness 的手机客户端：在手机上看会话、读进度、直接发消息，让电脑上的 DSH 继续干活。

连接只经过你自己的 Wi-Fi / 局域网，不经过任何云端中转。项目包含 **Android APK、iOS 原生客户端（无签名 IPA，由 GitHub Actions 构建）**、手机浏览器版、本机 DSH 桥接插件和配对中心。

GitHub 仓库：<https://github.com/locolocoer/dsh-bridge>

- iOS 无签名 IPA：[GitHub Release `ios-v1.0.0`](https://github.com/locolocoer/dsh-bridge/releases/tag/ios-v1.0.0) · [本地副本](dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa)
- [iOS 打包工作流](https://github.com/locolocoer/dsh-bridge/actions/workflows/ios-unsigned.yml)

![DSH Pocket 配对中心](screenshots/00-pair-center.png)

## 立即开始

### 1. 打开电脑上的配对中心

双击项目根目录的 **`打开配对中心.cmd`**，或在这台电脑的浏览器打开：

<http://127.0.0.1:47821/pair>

> 插件已经安装并在当前 DSH 桌面版中启用，桥接正在本机 `0.0.0.0:47821` 监听。  
> 如果 DSH 重启后 47821 被占用，桥接会自动换一个端口；`打开配对中心.cmd` 会读取最新端口。

### 2. 在手机上配对

**Android（推荐，安装 APK）**

1. 把 [`dist/DSH-Pocket-Android-1.0.0.apk`](dist/DSH-Pocket-Android-1.0.0.apk) 传到手机并安装（系统会提示允许“安装未知应用”）。
2. 打开 **DSH Pocket**。首次打开会看到“把 DSH 带在身边”。
3. 保持手机和电脑在同一个 Wi-Fi。在电脑配对中心保持 **App 扫码**，用手机相机扫描二维码；手机会通过 `dshpocket://pair?...` 打开 App 并自动配对。
4. 如果相机没有自动打开 App：直接回到 App，在“电脑地址”填配对中心显示的地址（例如 `http://192.168.31.199:47821`），再填入 8 位配对码，点 **连接我的 DSH**。也可以复制配对中心的深链，再点 App 里的 **粘贴配对链接，自动填写**。

**iPhone（原生 App，无签名 IPA 需自行重签）**

1. 下载 [`DSH-Pocket-iOS-1.0.0-unsigned.ipa`](dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa)，或从 [GitHub Release](https://github.com/locolocoer/dsh-bridge/releases/tag/ios-v1.0.0) 下载。
2. **无签名 IPA 不能直接安装**。请用 Sideloadly / AltStore / Xcode 等工具，以你自己的 Apple ID（免费账号约 7 天有效）或开发者证书重签名后安装到 iPhone；支持 TrollStore 等永久签名环境的设备也可直接使用该 IPA。
3. 手机和电脑在同一 Wi-Fi，打开 **DSH Pocket**，用 App 配对：在电脑配对中心点 **App 扫码**，用相机扫描 `dshpocket://pair?...`；如果扫码没有打开 App，就在 App 中手动填电脑地址与配对码，或复制配对链接后在 App 首页点“粘贴配对链接”。iOS 首次访问局域网会弹出“本地网络”权限，请选择允许；读取剪贴板时允许“粘贴”。

原生 iOS 客户端特性：iOS 15+、arm64、WKWebView + 共享手机界面、`dshpocket://` 深链、原生剪贴板桥、原生 `confirm/prompt` 对话框、键盘避让、硬件安全区适配。Bundle ID 为 `cn.dsh.pocket`。

**iPhone / 其他手机（不想重签时，无需安装的浏览器版）**

在配对中心切换到 **浏览器直接用**，用手机相机或浏览器扫描二维码。页面会自动打开并完成配对；之后也可以直接访问 `http://<电脑地址>:47821/m/`。把这个页面添加到主屏幕即可像应用一样使用。

### 3. 开始使用

- 在 **会话** 页搜索标题或项目，点任意会话查看最近消息。
- 在底部输入框发消息，点圆形箭头发送。DSH 正在运行时，可在输入框上方切换 **排队发送** / **立即插话**，也可以点 **停止**。
- 点 **新对话** 选择项目，新建一个工作目录内的会话。
- 右上角齿轮里可以查看连接信息、DSH 版本，或只在这台手机上断开连接。
- 要彻底撤销一部手机的访问权限，请在电脑配对中心“已配对的设备”里点 **移除**。

> 本次验收在本机 DSH 中创建了 2 个名为“DSH Pocket 连接测试”的测试会话，并实际收到模型回复 `pocket-ok`。它们可以在 DSH 侧栏归档或删除。

## 界面预览

| 配对（首次打开） | 会话列表 | 发送后 DSH 正在处理 |
|---|---|---|
| ![配对](screenshots/01-connect.png) | ![会话列表](screenshots/02-sessions.png) | ![正在运行](screenshots/05-chat-sending.png) |

| 收到回复 | 新对话选择项目 | 连接与设置 |
|---|---|---|
| ![收到回复](screenshots/07-chat-reply.png) | ![新对话](screenshots/03-new-session.png) | ![设置](screenshots/09-settings.png) |

## 已实现功能

- **会话列表**：标题、项目/工作区、最近消息预览、运行中状态、更新时间；搜索、全部/运行中筛选、刷新按钮与自动刷新。
- **会话详情**：最近 140 条消息窗口、向前加载更早消息、日期分隔、用户气泡与 DSH 回复卡片。
- **Markdown 渲染**：标题、列表、粗体/删除线/行内代码、链接、代码块（带复制按钮）；只保留文本，不执行远程脚本。
- **发消息**：将消息写入真实 DSH `session/prompt`（由 DSH 继续按自己的权限和模型设置执行）；支持排队 / 立即插话；失败时把内容放回输入框；草稿按会话保存在本机。
- **实时更新**：桥接通过 SSE 通知会话状态和消息变化；SSE 不可用时自动退回轮询。
- **停止与新建**：停止当前回复、按项目新建会话。
- **配对与安全**：10 分钟一次性配对码、每设备独立令牌（仅存哈希）、配对中心只接受本机回环访问、可随时撤销设备、拒绝跨站管理请求与 DNS rebinding Host。
- **双形态手机端**：Android APK（原生 WebView 外壳 + 深链 + 硬件返回/剪贴板桥）与手机浏览器版。
- **iOS 原生客户端**：Swift + WKWebView 外壳、深链与剪贴板/对话框桥、arm64 真机架构；GitHub Actions 在 macOS 上自动生成 Xcode 工程、构建并打包**无签名 IPA**（artifact，以及 `ios-v*` 标签的 GitHub Release）。

### v1 的限制

- **仅文本消息**：手机端不支持图片、文件、语音附件；附件与权限审批、DSH 的提问弹窗仍需要在电脑上处理。
- **不显示模型思维链和工具输出**：只展示真人用户消息与助手最终正文；运行中会显示“正在思考 / 正在使用工具 · 名称”。
- **仅限局域网**：没有公网穿透、云端中继、推送通知或远程唤醒。
- **iOS IPA 未签名**：供自签/侧载使用，不能像 App Store 应用一样直接安装；本次在 Windows 上完成 Actions 构建与静态验包，没有实体 iPhone 做安装实测。
- **列表范围**：隐藏空白会话与 subagent 子会话（可在桥接 API 加 `?all=1` 查看）；最多展示 400 条。
- **明文 HTTP**：请只在可信 Wi-Fi 使用，不要把 47821 端口映射到公网。需要跨公网时请自行放在带认证的 HTTPS 隧道/反向代理后面。

## 文件说明

| 路径 | 内容 |
|---|---|
| [`dist/DSH-Pocket-Android-1.0.0.apk`](dist/DSH-Pocket-Android-1.0.0.apk) | 可直接安装的 Android 1.0.0 发布包（已签名） |
| [`dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa`](dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa) | iOS 1.0.0 无签名 IPA（arm64，由 GitHub Actions 构建） |
| [`ios/`](ios/) | iOS 原生工程源：`project.yml`（XcodeGen）、Swift 代码、Info.plist、AppIcon、共享手机界面 |
| [`.github/workflows/ios-unsigned.yml`](.github/workflows/ios-unsigned.yml) | GitHub Actions：macOS 上编译、打包、上传无签名 IPA，打 `ios-v*` 标签时创建 Release |
| [`plugin/`](plugin/) | DSH 本机桥接插件（`dsh-pocket-bridge`），同时包含手机网页源码和配对中心页面 |
| [`plugin/index.js`](plugin/index.js) | Cordis 入口：启动 HTTP/SSE 桥接并监听 DSH 会话事件 |
| [`plugin/src/bridge.js`](plugin/src/bridge.js) | HTTP 服务、鉴权、配对、会话 API、预览缓存、SSE |
| [`plugin/src/normalize.js`](plugin/src/normalize.js) | 把 DSH 原始事件转成手机端安全的用户/助手消息模型 |
| [`plugin/public/`](plugin/public/) | 手机 Web 界面（`index.html` / `app.js` / `styles.css` / `markdown.js`）和配对中心 |
| [`android/`](android/) | Android 工程（纯 Android SDK，无第三方运行时依赖） |
| [`tools/tests/bridge.test.mjs`](tools/tests/bridge.test.mjs) | 17 项桥接 API 集成检查（不需要 DSH 在运行） |
| [`tools/ui-flow.mjs`](tools/ui-flow.mjs) | 真实 DSH 的手机 Web 端到端流程（创建测试会话并真实发消息） |
| [`tools/file-flow.mjs`](tools/file-flow.mjs) | 按 Android 打包后的 `file://` 资源模式验证深链配对、会话、返回键、断开 |
| [`tools/pair-shot.mjs`](tools/pair-shot.mjs) | 配对中心渲染与刷新检查 |
| [`tools/ios-bridge-flow.mjs`](tools/ios-bridge-flow.mjs) | 用 Promise 风格的 `window.DSHPocket` 模拟 iOS 原生桥，验证剪贴板配对与代码复制 |
| [`tools/verify-ios-ipa.py`](tools/verify-ios-ipa.py) | 校验 IPA 的 bundle、Info.plist、arm64 Mach-O、网页资源和“无签名”状态 |
| [`tools/make-app-icon.mjs`](tools/make-app-icon.mjs) | 从共享 SVG 生成 iOS 1024×1024 AppIcon |
| [`打开配对中心.cmd`](打开配对中心.cmd) | 读取桥接实际端口并打开配对中心 |
| [`tools/build-apk.ps1`](tools/build-apk.ps1) | 离线可复现构建脚本 |
| [`screenshots/`](screenshots/) | 实机视口渲染截图 |

## 架构与安全边界

```text
Android WebView / iOS WKWebView / 手机浏览器
      │  Bearer 设备令牌（局域网 HTTP）
      ▼
dsh-pocket-bridge  (0.0.0.0:47821，独立于 DSH Web GUI)
      │  Cordis Host services
      ▼
DSH sessionController: list / events / state / prompt / cancel / create
```

桥接是 DSH 的 Host 插件，但**不代理** DSH 的任意远程接口。它只暴露以下能力：

| 方法 | 路径 | 作用 |
|---|---|---|
| `GET` | `/api/sessions` | 可见会话列表（标题/项目/预览/运行状态） |
| `POST` | `/api/sessions` | 新建会话（可选 `cwd`） |
| `GET` | `/api/sessions/:id` | 会话摘要、状态、最近消息、活动；支持 `before` 向前翻页 |
| `POST` | `/api/sessions/:id/messages` | 发送文本消息；`mode: queue \| steer` |
| `POST` | `/api/sessions/:id/cancel` | 停止当前回复 |
| `GET` | `/api/events` | 变更信号 SSE（拿到信号后手机重新拉取） |
| `POST` | `/api/pair` | 一次性配对码换设备令牌 |

管理面（`/pair` 与 `/api/admin/*`）只允许来自本机回环地址**且** Host 为 `127.0.0.1` / `localhost` / `[::1]` 的请求；管理写请求还要求 `X-DSHP-Admin: 1` 自定义头。配对码 10 分钟过期、使用一次即失效；同一 IP 每分钟最多 8 次错误尝试。每台手机独立令牌，服务端只保存 SHA-256 摘要，可在配对中心单独撤销。

桥接状态位于 `%USERPROFILE%\.dsh\dsh-pocket\`：

- `state.json`：设备令牌摘要与最近消息预览缓存（预览仅为列表提示，每次插件激活会用当前规范化器重建）。
- `runtime.json`：当前端口、局域网地址、配对页面 URL，供“打开配对中心”脚本定位。

模型工具仍按 DSH 当前会话的权限策略执行；手机端只负责把消息送入 DSH。不要把本应用当成远程安全隔离层。

Android 与 iOS 外壳共用 [`plugin/public/`](plugin/public/) 中的同一套手机 Web UI：Android 在 Gradle 构建时同步到 `assets/www`；iOS 在 Actions 中执行 `sh ios/sync-web.sh` 同步到 `DSHPocket/www`，再由 `project.yml` 以文件夹资源打包进 App。iOS 原生桥通过 `WKScriptMessageHandler` 提供异步剪贴板、设备名、原生确认/输入对话框；JS 中的 `window.DSHPocket` 桥已兼容同步（Android）和 Promise（iOS）两种返回。

## 构建与验证

本机已验证的环境：Windows、DSH `0.3.0-rc.5`、JDK 17、Android SDK 35 / build-tools 35.0.0、Gradle 8.9。

### 桥接 API 检查（无需运行 DSH）

```powershell
node tools/tests/bridge.test.mjs
```

应输出 `17 checks passed`。

### 手机 Web 端到端（真实 DSH；会调用模型并创建测试会话）

保持 DSH 和桥接在线，然后执行：

```powershell
node tools/ui-flow.mjs
node tools/file-flow.mjs
node tools/pair-shot.mjs
node tools/ios-bridge-flow.mjs
```

`ui-flow.mjs` 会通过手机视口配对、新建会话、发送“请只回复 pocket-ok”，并等待真实回复出现；它会在结束时撤销本次测试设备，但测试会话会保留在 DSH 中。

`file-flow.mjs` 使用与 Android APK 相同的 `plugin/public` 文件以 `file://` 加载，验证 `dshpocket://pair` 深链配对、打开真实会话、草稿按钮状态、Markdown、返回键和断开；该脚本在桌面 Edge 上通过 `--disable-web-security --allow-file-access-from-files` 模拟 WebView 对本地打包资源的访问许可。

`ios-bridge-flow.mjs` 用 Promise 返回值的模拟 `window.DSHPocket` 验证 iOS 原生桥契约：异步读取剪贴板自动配对、设备名显示，以及异步 `copyText`。它已在真实桥接与手机界面上通过，且同样会撤销测试设备。

以上脚本需要 Edge 位于 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`，否则请改 `tools/cdp.mjs` 的 `EDGE` 常量。

### iOS 无签名 IPA（GitHub Actions）

[`.github/workflows/ios-unsigned.yml`](.github/workflows/ios-unsigned.yml) 在 `push main`、`pull_request`、手动 `workflow_dispatch` 和 `ios-v*` 标签时运行：

1. `actions/checkout@v4` 检出代码；
2. `sh ios/sync-web.sh` 同步共享手机界面；
3. `brew install xcodegen` 并用 `project.yml` 生成 Xcode 工程；
4. 在 `macos-15`（Xcode 16.4）上用 `xcodebuild -sdk iphoneos CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO` 构建 arm64 `.app`；
5. 断言没有 `_CodeSignature`，打包为 `dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa`，用 `actions/upload-artifact@v4` 上传 artifact `DSH-Pocket-iOS-unsigned`；
6. 推送 `ios-v*` 标签时用 `gh release create` 把 IPA 挂到 GitHub Release。

**已验证**：[run 51703933377](https://github.com/locolocoer/dsh-bridge/actions/runs/51703933377) 在 Xcode 16.4 上 `BUILD SUCCEEDED`；日志确认 `DSHPocket: Mach-O 64-bit executable arm64`、`code object is not signed at all`。下载的 artifact 经 `tools/verify-ios-ipa.py` 检查通过：Bundle `cn.dsh.pocket` 1.0.0 (1)、MinimumOSVersion 15.0、`dshpocket` URL scheme、ATS/本地网络描述键、`www` 7 个资源、无 `_CodeSignature` / provisioning。

`ios-v1.0.0` 标签的 [Release 构建 run 51704507339](https://github.com/locolocoer/dsh-bridge/actions/runs/51704507339) 同样成功并自动创建了 GitHub Release。官方 Release IPA：**402,587 字节，SHA-256 `0C4D824D6399F9157172D1B3A26B18325BAD1F5663D4553865F5E60911B3C9C7`**；仓库内 `dist/` 与本地交付包使用同一文件。

本地校验 IPA：

```powershell
python tools/verify-ios-ipa.py dist/DSH-Pocket-iOS-1.0.0-unsigned.ipa
```

Actions 构建日志（摘要）：

```text
Xcode 16.4 / iPhoneOS18.5.sdk
DSHPocket: Mach-O 64-bit executable arm64
DSHPocket.app: code object is not signed at all
** BUILD SUCCEEDED **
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

APK 内容：应用 ID `cn.dsh.pocket`，版本 `1.0.0` (1)，`minSdk 26`，`targetSdk 34`，仅申请 `INTERNET` 与 `ACCESS_NETWORK_STATE`。APK 的 Web 资源由 Gradle `syncWebAssets` 任务从 `plugin/public` 同步（只打包 `index.html`、`app.js`、`styles.css`、`markdown.js`、`icon.svg`、`manifest.webmanifest`），不会把配对中心的管理页面打包进手机。

### 安装后的桥接插件

插件以本地目录 bundle 方式安装在当前 DSH Desktop profile 的 `package.json` 与组合层中；`plugin/` 是这个本地包的源目录。修改 `plugin/` 后重新让 DSH 重载该插件即可生效（`plugin/index.js`、`plugin/src/*` 变更需要重载；`plugin/public/*` 是每次请求实时读取，会立刻生效）。

## 故障排查

- **手机连不上 / “配对码不正确或已过期”**
  1. 确认手机和电脑在同一个 Wi-Fi，且不是“访客网络”或开启了 AP 隔离。
  2. 在电脑上访问 `http://127.0.0.1:47821/api/health`，返回 `"ok": true` 说明桥接正常。
  3. 用电脑访问 `http://<局域网IP>:47821/api/health`（当前为 `192.168.31.199`）。若电脑可以而手机不行，通常是 Windows 防火墙拦截：请在“Windows Defender 防火墙 → 允许应用通过防火墙”中允许 DeepSeek Harness 的**专用网络**入站，或为 TCP 47821 添加仅限专用网络的入站规则。
  4. 在手机浏览器打开 `http://<局域网IP>:47821/api/health` 作交叉验证；打不开就是网络/防火墙问题，不是 App 问题。
  5. 配对码每 10 分钟或每次使用后自动换新，以电脑页面上当前显示为准。
- **扫二维码没有打开 App**
  在 App 里手动填电脑地址和配对码，或复制二维码下方的配对链接后在 App 首页点“粘贴配对链接”。部分相机/扫码软件不会跟随自定义 `dshpocket://` 链接。
- **iOS IPA 装不上 / 提示未签名**
  这是预期的：交付物是**无签名 IPA**，需要先用 Sideloadly、AltStore 或 Xcode 以你的 Apple ID/证书重签。免费账号的签名通常 7 天后需要重新签名。
- **iOS App 连不上电脑**
  首次打开 App 时允许“本地网络”权限；若曾拒绝，请到 iOS 设置 → 隐私与安全性 → 本地网络里为 DSH Pocket 打开。若系统阻止了粘贴，在读取剪贴板时点“允许粘贴”，或改为手动输入电脑地址和配对码。
- **显示“与电脑的连接中断”**
  确认电脑没有睡眠、DSH 仍在运行；点横幅的“重试”。如果换了 Wi-Fi 或电脑 IP 变化，请在 App 设置中断开连接，用新地址重新配对。
- **发送后一直“DSH 正在思考”**
  在电脑 DSH 窗口查看该会话是否在等待权限审批或提问；手机端无法回答这些弹窗。模型/账号错误也会先在电脑 DSH 中表现为错误，手机端可能只看到运行结束或超时。
- **电脑重启后**
  桥接插件随 DSH 自动启动，已配对设备会保留；在配对中心点“刷新”或重新打开 App 即可。如果端口改变，用 `打开配对中心.cmd` 打开新端口。

## 卸载

1. 在配对中心移除所有已配对设备（或先在手机 App 设置里断开）。
2. 在 DSH 的“插件”里禁用/移除 `DSH Pocket 手机桥接`。
3. 关闭 DSH 后可删除 `%USERPROFILE%\.dsh\dsh-pocket`（只含配对/预览/端口运行时信息）。
4. 在手机上卸载 DSH Pocket。
