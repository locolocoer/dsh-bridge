# 扫码连接与配对码输入修复

v1.2.5 为手机原生 App 的配对页新增 **扫码连接**，并修复配对码输入框中“点一次键出现两个字母”的问题。

## 扫码连接

配对页（首次打开或断开后）在“连接我的 DSH”下面新增 **扫码连接** 按钮。它只在包含 `window.DSHPocket.scanPairCode()` 的原生 v1.2.5 App 中出现；电脑浏览器/PWA 或旧版 App 没有这个按钮，不会显示一个不可用的入口。

点击后：

1. App 打开全屏相机扫码页（Android 使用后置相机；iOS 使用 `AVFoundation` 的 `AVCaptureMetadataOutput`）：
   - 只识别二维码
   - 中间有取景方框提示；实际识别不局限于方框
   - 提供 44 pt / 48dp 以上触控的“取消”
2. 第一次点击扫码时系统才申请相机权限：
   - iOS：`NSCameraUsageDescription` 说明用途
   - Android：`CAMERA` 权限 + 运行时请求
   - 拒绝/关闭权限时扫码页内会显示原因，仍可手动输入配对码或粘贴链接
3. 扫到二维码后，原生只把解码出的**原始文本**返回网页；网页使用已有的 `parsePairLink` 校验：
   - App 深链：`dshpocket://pair?url=<bridge-url>&code=<code>`（电脑配对中心“App 深链”二维码）
   - 网页链接：`https://<host>/<prefix>/m/#pair=<code>`（“手机浏览器”二维码）
   - 纯桥接地址链接（无 code）会填入电脑地址并提示继续输入配对码
   - 其它任意 QR 内容只会提示“没有识别到 DSH Pocket 配对二维码…”，**不会把扫码结果当 URL 打开**
4. 有效扫码后复用粘贴链接的同一流程：填入电脑地址与配对码并调用 `attemptPair` 自动连接；成功后进入会话列表

### 原生实现

- **Android**：`MainActivity.Bridge.scanPairCode()` 启动 `.QrScanActivity`（`exported=false`、固定竖屏），通过 `startActivityForResult` 返回字符串；`QrScanActivity` 使用系统 Camera API 预览并在后台线程用 ZXing `MultiFormatReader` 识别，节流约 180 ms/帧并尝试旋转 Y 平面。`android/app/libs/zxing-core-3.5.3.jar` 是 Maven Central 的未修改 `com.google.zxing:core:3.5.3`（Apache 2.0，SHA-256 记录在 `android/app/libs/README.md`），随 APK 打包，不需要运行时下载。`AndroidManifest.xml` 声明 `CAMERA`、`.QrScanActivity`，并把相机硬件标为 `required=false`（无相机设备可安装，扫码页会说明不可用）。
- **iOS**：`PocketViewController` 的 JS bridge 新增 `scanPairCode()`；native 的 `case "scanPairCode"` 全屏 present 一个 `QRScanViewController`。新 Swift 文件使用 `AVCaptureSession` + `AVCaptureVideoPreviewLayer` + `AVCaptureMetadataOutput`（只设 `.qr`），相机权限被拒绝、无可用相机或启动失败时页面内显示中文说明；“取消”/返回会 dismiss，并把空字符串回调给 JS。`Info.plist` 新增相机用途说明。
- 两个平台都只会在用户点“扫码连接”后启动相机；没有后台相机使用。JS 端通过 `Promise.resolve(window.DSHPocket.scanPairCode())` 兼容 Android 同步返回与 iOS Promise。
- 扫码期间“扫码连接”按钮禁用，返回或失败后恢复。页面已离开 connect view 时，迟到的扫码结果只会被忽略，不会在别处触发操作。

## 配对码输入“一键两字母”修复

旧版在 `input` 事件里立即 `formatCode(value)` 并回写 `input.value`（转大写、插入连字符）。在以下场景输入框值会被反复改写：

- 输入小写字母：`formatCode` 每键都转成大写
- 使用中文/日文等 IME：改写 value 发生在 composition 期间，键盘可能再次提交/重放这次按键
- `autocomplete="one-time-code"` + `autocapitalize="characters"` 又会叠加系统的一次性验证码/自动大写行为

这些回写和输入法组合会让一次按键的文本被提交两次。v1.2.5 改为：

- **`input` 事件不再改写输入值**，不会在键入或 composition 中设置 `input.value`
- 监听 `compositionstart` / `compositionend`；composition 结束后才整理
- `blur`（离开输入框）时才把已输入内容整理成 `ABCD-EFGH` 大写样式；点“连接我的 DSH”时 `blur` 先触发，提交处理器仍再用 `normalizeCode()` 取 8 位码
- 移除 `autocomplete="one-time-code"`，改为 `autocomplete="off"`、`autocapitalize="off"`；视觉大写继续由 CSS `text-transform: uppercase` 提供
- `maxlength` 从 12 调到 20，允许粘贴带空格/连字符的码；实际最多仍取 8 位字母数字
- 扫码、粘贴链接、粘贴配对码这些程序化填充仍直接使用 `formatCode()`；粘贴链接流程不变

## 生效条件

- 扫码是**原生能力**：需要安装 v1.2.5 的 iPhone IPA（重新签名）或 Android APK；v1.2.4 及更早的原生壳里没有 `scanPairCode`，按钮不会出现
- 配对码输入修复在网页前端里，安装 v1.2.5（或刷新浏览器/PWA 页面）即生效；不需要桥接端配合
- 扫描的二维码由电脑配对中心生成（`打开配对中心.cmd`）；二维码所含的临时配对码仍然只有 10 分钟有效，旧码过期请刷新配对中心
- 扫码不会绕过配对校验：仍走 `/api/pair` 的一次性配对码、令牌哈希存储与设备撤销

## 验证

- `node tools/tests/pairing.test.mjs`（5 项静态/接线检查）：输入框不再启用 OTP/强制大写；`input` 不再回写、存在 composition/blur 整理；扫码按钮与 `applyPairLinkText` 接线；Android CAMERA/扫描 Activity/ZXing jar/bridge 方法；iOS 相机用途说明、QR 元数据设置与 bridge 方法
- Android `tools/build-apk.ps1` 构建成功：新增 ZXing jar 后 APK 305,559 字节，`QrScanActivity` 与 `MainActivity` 参与 dex 编译
- iOS 由 `ios-v1.2.5` GitHub Actions（run 51787296381）在 macOS 上编译打包成功，Swift 相机代码首次通过该构建验证；IPA 446,749 字节、Bundle 1.2.5 (14)
- **未在实体 Android/iPhone 上实际打开相机扫码**；本轮环境没有连接摄像头/真机，也没有重新运行 Edge 浏览器自动化。原生代码按 API 文档实现，真机首次使用如遇权限/对焦问题请反馈截图或系统版本
