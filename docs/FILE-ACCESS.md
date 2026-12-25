# 在手机端直接访问聊天记录里的文件

v1.1.4 起，DSH 回复中出现的本地文件引用不再只是字符串：聊天里会显示可点击的**文件卡片**，点击后在手机内打开文件查看器。

## 怎么用

1. 让 DSH 在回复中给出本地文件路径或 Markdown 链接，例如：
   - `[说明文档](<C:/Users/14579/Desktop/DSH/dsh-pocket/README.md>)`
   - `[安装包](<C:/Users/14579/Desktop/DSH/dsh-pocket/dist/DSH-Pocket-Android-1.1.4.apk>)`
   - `` `docs/FILE-ACCESS.md` ``
   - `C:\Users\14579\Desktop\DSH\dsh-pocket\docs\FILE-ACCESS.md`
2. 手机打开该会话，消息下方会出现文件卡片：文件名/链接标签、文件类型、大小；带 `#L10-L11` 的链接还会显示行号范围。
3. 点文件卡片打开查看器；返回按钮（或 Android 硬件返回 / `Esc`）回到会话。

当前可以打开：

- Markdown 文档：按文档渲染（标题、列表、粗体、链接、代码块等）
- 文本/代码/JSON/YAML/日志等：带行号的文本视图；`#L10-L11` 行锚点会高亮并滚动到对应行
- 图片：应用内预览（PNG、JPEG、GIF、WebP、HEIC、SVG 等）
- PDF：应用内 PDF 框；若系统不允许内嵌显示，仍可通过分享/下载保存
- 音频、视频：应用内播放器控件
- 压缩包、APK、IPA、EXE 等二进制文件：说明卡片 + 分享/下载按钮
- 任何文件（≤256 MB）都可以通过右上角按钮进行系统分享/下载：新版 iOS 原生壳使用系统分享面板，可“存储到文件”、AirDrop 或用其它 App 打开；浏览器/Android 走标准下载回退，具体行为取决于宿主 WebView 对下载的支持。

## 链接识别规则

后端 `plugin/src/files.js` 在每次读取一页会话消息时扫描文本（仅当前加载到手机的页面，包括“加载更早的消息”取回的页面）：

- Markdown 链接：`[label](<path with spaces/file.md#L10-L11>)`、`[label](path)`、`[label](file:///C:/...)`，跳过 `https://`、`mailto:` 等外部/特殊协议
- 行内代码中的路径：`` `readme.md` ``、`` `dir/with space/file.txt` ``
- 原始绝对路径：Windows 盘符/UNC、POSIX 路径
- 相对路径：Markdown 链接或行内代码中相对会话 `cwd` 的路径

只有**真实存在、是普通文件、大小 ≤ 256 MB** 的候选才会成为文件卡片；目录、不存在的路径、目录穿越尝试不会出现在卡片里。`http(s)` 链接仍按普通外链渲染。

## 安全边界

- **按会话授权**：某个文件只有在本会话最近加载的手机消息里被引用过，才会写入该会话的授权集合；没有权限的文件（同一工作区内但聊天没提过的文件、工作区外但未引用过的文件）即使知道绝对路径也返回 `403 file_not_authorized`。
- **短期能力**：授权集合保存在运行中的桥接进程内存里，按会话隔离，最后一次扫描后 24 小时过期；桥接重启后需要重新打开会话刷新授权。
- **鉴权**：`GET /api/sessions/:id/file?path=...` 走与其它 API 相同的 `Authorization: Bearer <device token>`，无效/撤销的设备令牌返回 401。下载 URL 不包含 bearer token；iOS 原生分享由系统下载任务在 Swift 侧携带 Authorization 头。
- **路径规范化**：请求路径经 `realpath` 规范化，必须命中该会话的授权集合（精确匹配）。不使用字符串前缀放行，因此 `..` 穿越、软链接指向未授权文件都会被拒绝。
- **响应防护**：文件流响应带 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: sandbox`、`Cache-Control: private, no-store`；HTML/SVG 不会被作为可执行页面渲染（SVG 只用 `<img>` 显示，HTML 作为源码文本显示）。
- **大小限制**：单文件最大 256 MB；文本/Markdown 超过 1.2 MB 时只显示说明不内嵌全文（仍可分享/下载）。
- **不使用任意 URL 下载**：iOS 原生 `shareFile` 只接受 `http/https` URL；调用方只使用已授权的文件端点 URL。

## 已知限制

- 本文覆盖的是**消息文本中的本地文件引用**。DSH 事件里原生 `file`/`image` 内容块由 v1.1.5 的附件上传/展示路径处理（见 [`UPLOADS.md`](UPLOADS.md)），通过 DSH 附件存储读取，不依赖本地路径引用；v1.1.4 的初版只显示占位文本。
- 仅扫描当前加载的消息页面，不会为未加载的更早历史建立授权；滚动加载更早消息后会刷新授权。
- PDF 内嵌预览/媒体播放依赖 WKWebView 的系统能力，个别格式或编码可能无法内嵌，此时使用右上角系统分享保存。
- iOS 系统分享面板与“存储到文件”需要安装包含 `shareFile` 原生桥的 v1.1.4 壳；浏览器/Android 只有标准 `<a download>` 回退。

## 代码与测试

- 后端文件引用扫描、类型识别与 MIME：`plugin/src/files.js`
- 文件端点与授权：`plugin/src/bridge.js`（`handleSessionRead`、`rememberFileGrants`、`handleFileRead`）
- 本地 Markdown 链接渲染：`plugin/public/markdown.js`
- 手机端文件卡片/查看器/下载分享：`plugin/public/app.js`、`styles.css`、`index.html`
- iOS 原生分享：`ios/DSHPocket/PocketViewController.swift`（`shareFile`）
- 后端与权限测试：`node tools/tests/files.test.mjs`（6 项：解析、授权范围、令牌、流响应头、二进制完整性、穿越拦截）
- 手机视口端到端：`node tools/file-access-flow.mjs`（隔离测试桥接；验证文件卡片、44px 触控、Markdown/源码/图片/外部文件/二进制预览、行高亮、关闭回焦、原生分享参数）
