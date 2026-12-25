# 手机端在对话框上传图片和文件

v1.1.5 起，手机聊天输入框左侧新增回形针按钮：可以在对话框里选择图片或文件，与文字一起发送，也可以只发送附件。附件直接进入 DSH 的附件存储，并成为这条真实用户消息的一部分；DSH 和电脑端看到的是原生 `image` / `file` 附件内容块，而不是本地路径字符串。v1.1.6 修复了上传请求失败（例如电脑端桥接仍是旧版、上传接口返回 404）时界面一直停在“上传中… 99%”的问题：现在会立刻显示“上传失败 · 点按重试”；404 还会提示需要完全退出并重新启动 DSH。

## 怎么用

1. 在电脑上完全退出并重新打开 DSH（加载 v1.1.5 桥接后端，见下方“生效条件”）。
2. 打开手机 DSH Pocket，进入任意会话。
3. 点输入框左侧的**回形针**，从系统选择器里选一张或多张图片、一个或多个文件；相机/相册/“文件”中可选的类型由系统选择器决定。
4. 选中的附件出现在输入框上方：
   - 图片显示本地缩略图
   - 文件显示类型图标和文件名
   - 状态为 `正在准备…`、`上传中… n%`、`已就绪` 或 `上传失败 · 点按重试`
   - 每个附件右上角有 44×44 移除按钮
5. 附件全部“已就绪”后，可带文字发送，也可不输入文字直接发送；一条消息最多 20 个附件。
6. 发送后消息会先以“发送中…”的附件卡片出现；DSH 接受后，真正的图片缩略图和文件卡片出现在会话中。点图片可在应用内查看大图，点文件可打开文件查看器（文本带行号、Markdown 渲染、PDF/媒体等）。右上角按钮可系统分享/下载。

## 支持的类型与限制

- **图片**：DSH 接受的 `image/png`、`image/jpeg`、`image/webp`、`image/gif` 直接上传。
- **HEIC/HEIF/AVIF 等浏览器能解码的其它图片**：手机端先用 Canvas 转成 JPEG（长边最多 4096px，质量 0.9）再上传，文件名扩展名改为 `.jpg`。不能解码时显示“这个图片格式暂不支持，请选择 JPEG、PNG、WebP 或 GIF 图片”。
- **其它文件**：原样逐字节上传（包括 SVG、压缩包、APK、文档、音频、视频等）。SVG 作为普通文件，不作为可执行图片内嵌。
- 客户端限制：单个图片 ≤ 50 MB，单个普通文件 ≤ 100 MB，一条消息 ≤ 20 个附件。Web 端会先拦截超大文件；桥接端还有相同的流式上限并返回 413。
- DSH 仍会执行自己的图片准入（`maxImageBytes` / `maxImagesPerMessage` / `maxMessageImageBytes` / 解码尺寸/像素校验）并生成规范化的图片存储；DSH 的存储和模型视觉能力决定该图片能否被模型看到（如果当前模型不支持 image input，DSH 会拒绝带图消息并返回错误，手机端会恢复输入框和附件）。
- **空文件**不允许发送。
- 发送时如果网络中断或 DSH 拒绝，输入文字和已就绪的附件都会恢复到输入框；单个附件上传失败时不会发送，点按失败的状态区域可重试上传（重新取得新凭证）。如果错误提示是“上传接口尚未加载”或接口 404，说明电脑端桥接进程还是旧版：需要完全退出（包括托盘/后台进程）并重新打开 DSH，而不是只重开手机 App。

## 数据流（v1.1.5）

```text
手机 Web/原生 WebView
  │ 点回形针 → <input type=file multiple>
  │ POST /api/sessions/:id/uploads?name=…&kind=image|file&mediaType=…
  │ Content-Type: application/octet-stream（流式原始字节，Authorization: Bearer）
  ▼
DSH Pocket 桥接（plugin/src/bridge.js）
  │ ctx.fileUploads.uploadStream() / uploadImageStream()
  │ 返回本会话的暂存凭证 receiptId（DSH 生成 UUID，按 Agent/Session 隔离）
  ▼
DSH fileUploads（dsh-client-file-upload）
  │ 文件 / 规范化图片存入 DSH attachments（sha256 内容寻址）
  ▼
手机发消息：POST /api/sessions/:id/messages
  │ body: { text, mode, requestId, receipts: [receiptId…] }
  ▼
DSH sessionController.prompt(content: [{type:'text',…},
  {type:'file', receiptId}…])
  │ resolvePromptFileReceipts → attachments.admitPromptContent
  │ 暂存凭证转成持久 ImageAttachmentRef / FileAttachmentRef
  ▼
DSH 用户消息持久化 → 手机会话详情
  └─ 图片：inline <img>（短时签名 URL）+ 点击进入查看器
  └─ 文件：文件卡片 → /api/sessions/:id/attachments/file（Bearer）
```

### DSH 接口（已对当前安装的 DSH 0.3.0-rc.5 源码核对）

- `ctx.fileUploads.uploadStream({sessionId, data: AsyncIterable<Uint8Array>, signal, name})` → `{receiptId, file}`
- `ctx.fileUploads.uploadImageStream({sessionId, data, mediaType, signal, name})` → `{receiptId, image}`
- `ctx.sessionController.prompt` 的 `PromptContentPart` 支持 `{type:'text', text}`、`{type:'image', mediaType, data, name}`、`{type:'file', receiptId}`。本桥接统一使用先上传再发送的 `receiptId` 路径，图片和普通文件都由 DSH 的 `fileUploads` 准入、规范化并落盘。
- 读写附件：`ctx.attachments.readImage(ref)`、`ctx.attachments.readFileStream(ref, signal)`；图片也可以经 `sessionController.attachment({sessionId, attachment})` 读取。

## 安全边界

- **发送需要设备令牌**：上传端点和发消息端点都在公开 API 鉴权之后；无 Bearer 上传返回 401。
- **凭证只在本会话有效**：`receiptId` 是 DSH 为当前 Agent/Session 生成的随机 UUID，DSH 在 `prompt` 时校验并只消费一次；把别的会话的 receipt 拿来发送会被 DSH 拒绝。
- **客户端不能伪造附件引用**：手机只能提交 receiptId，不能直接提交 `attachmentId`；DSH 在 `resolvePromptFileReceipts` 中把当前会话的 receipt 解析成真实附件引用。客户端也没有直接写 DSH 附件存储的接口。
- **读取按会话授予**：桥接在读取一页会话详情时，只把消息中实际出现的附件引用加入内存授权表（24 小时过期）。`/attachments/file` 与 `/attachments/image` 只服务该会话当前消息里出现的 `attachmentId`，其它 id 返回 403。
- **图片内联 URL**：为了能在 `<img>` 中加载，图片 URL 带 HMAC 签名（绑定 sessionId、attachmentId、expiry，默认 24 小时）；签名 URL 只对图片、且只对已授权的附件有效。文件附件始终需要 Bearer。URL 应像普通会话内容一样避免随意转发。
- **不落盘在桥接**：上传字节通过流直接交给 DSH 的 `attachments` 服务，桥接不把上传内容另存为本地文件；桥接只保存 receiptId 对应的短期授权元数据（内存）。
- **大小限制**：桥接端按流计数，超出上限中止并返回 413；超限后 DSH 侧最多只保留已写入的暂存对象（未绑定到任何成功消息，不可通过会话访问）。
- **不执行上传内容**：图片只作为图片展示，SVG 当普通文件/源码；文本预览和 Markdown 渲染继续使用原有转义/安全 URL 规则。

## 手机原生外壳

- **iOS WKWebView**：系统自带 `<input type=file>` 选择相册/文件；v1.1.4 起的原生壳已提供文件系统分享桥（保存/分享已发送或引用的文件）。无需新的原生方法。
- **Android WebView**：此前只设置了默认 `WebChromeClient`，点击 `<input type=file>` 不会弹出选择器。v1.1.5 在 `MainActivity` 中增加了 `onShowFileChooser` + `onActivityResult`，用 `ACTION_GET_CONTENT`（`*/*`、`EXTRA_ALLOW_MULTIPLE`、`CATEGORY_OPENABLE`）调起系统选择器，不申请存储权限。用户取消时回调 `null`，WebView 可以继续再次选择。

## 生效条件

- 上传 API 在桥接后端（v1.1.5），需要 DSH 桌面端完全重启后才会加载；此前运行的旧进程不包含此路由（尝试上传时前端会提示上传失败）。
- 已在运行的旧版桥接（如 v1.1.1）无法被热重载；本机当前进程的版本可用 `GET /api/health` 确认。
- 新版手机界面随静态文件即时生效；旧版原生壳只要内核是 WKWebView/Android WebView 也能使用上传，但 Android 必须更新到 v1.1.5 的 APK 才有文件选择器；iOS 旧壳的 `<input type=file>` 本身由系统支持。

## 测试

- `node tools/tests/uploads.test.mjs`（8 项）：上传鉴权、流式字节、文件名、图片 MIME 校验、DSH image admission 调用、体积上限、receipt → prompt 内容解析、会话附件元数据与签名 URL、文件/图片读取权限、正常化。
- `node tools/upload-flow.mjs`（隔离测试桥接 + 手机视口 Edge）：回形针 44×44、选择文件与图片、缩略图、就绪状态、44×44 移除按钮、发送带 receipt 的 prompt、发送后的内联图片与文件卡片、应用内查看器、仅附件无文字消息；覆盖前端上传/展示全流程，不会碰真实会话或你的 iPhone 配对。
- 原有 `file-access-flow.mjs` 与 `files.test.mjs` 继续覆盖聊天里的本地文件引用；新增附件展示不改变本地路径引用行为。
