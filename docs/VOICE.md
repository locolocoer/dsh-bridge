# 手机语音输入（v1.2.10）

v1.2.10 在对话输入框旁新增麦克风按钮。点一下开始说话，识别结果会**填入输入框**（不会自动发送），你可以继续编辑后再点发送。

## 按钮与交互

- 位于输入框与发送按钮之间，样式与附件按钮一致（44×44 圆形热区）；不支持语音的旧 App / 浏览器里按钮隐藏
- 识别中按钮显示高亮脉冲，输入区下方提示：“正在听你说话… 识别完成后会填入输入框，可编辑后发送”
- 识别结果插入到**开始录音时的光标/选区位置**：
  - 如果期间输入框内容被改动过，则追加到当前内容末尾
  - 英文/数字与已有文字相邻时会自动补一个空格
  - 更新当前会话草稿并保存，自动调整输入框高度；显示 toast “语音已转成文字，可编辑后发送。”
- 识别为空：toast “未识别到语音，请再试一次。”；切换了会话：不填入并提示；权限/服务错误会给出对应提示
- 语音与文字共用同一个发送按钮，不会自动发送整段话

## 三端实现

### Android 原生 App（v1.2.10+）

- `MainActivity.Bridge.startVoiceInput()`（`@JavascriptInterface`）启动系统 `RecognizerIntent.ACTION_RECOGNIZE_SPEECH`（自由说、系统默认语言、提示“说出你要发送的内容”），通过 `startActivityForResult(…, VOICE_INPUT_REQUEST_CODE=4303)` 等待结果
- `onActivityResult` 取 `RecognizerIntent.EXTRA_RESULTS` 的第一条匹配；等待上限 180 秒；重复调用时不会并行弹两个语音对话框
- 使用系统语音识别界面，麦克风由系统/语音服务 App 采集；本 App **不申请 `RECORD_AUDIO` 权限**。如果没有可用的语音识别服务，会 toast“当前手机没有可用的语音识别服务”并返回空串
- 识别 UI 是系统对话框（不是应用内自绘）

### iOS 原生 App（v1.2.10+）

- 新增 `VoiceInputViewController.swift`（全屏原生界面：标题、说明、实时转写文本区、状态、取消/完成按钮）
- 权限流程：`SFSpeechRecognizer.requestAuthorization` → 麦克风权限 `requestRecordPermission` → 开始识别
- 使用 `SFSpeechAudioBufferRecognitionRequest` + `AVAudioEngine` 采集麦克风，`SFSpeechRecognizer` 的 `recognitionTask` 返回实时 `bestTranscription.formattedString`，支持部分结果与最终结果；`taskHint = .dictation`，`requiresOnDeviceRecognition = false`（由系统语音识别服务决定是否联网）
- 识别语言取系统首选语言，取不到时回退 `zh-CN`；识别最终结果自动结束并填入；用户可随时点“完成”提交当前转写，或“取消”放弃
- 权限被拒绝/设备不可用/没有听清会给中文错误提示；“完成”在错误状态下禁用，可点“取消”关闭
- `Info.plist` 新增 `NSMicrophoneUsageDescription` 与 `NSSpeechRecognitionUsageDescription`
- `PocketViewController` 的原生 JS bridge 新增 `startVoiceInput()` 与 `case "startVoiceInput"`，把识别文本 resolve 回网页层

### 手机浏览器（非原生壳）

- 使用 Web Speech API：`window.SpeechRecognition || window.webkitSpeechRecognition`
- `lang`：浏览器语言以 `zh` 开头用其语言，否则 `zh-CN`；`interimResults = true`、`continuous = false`；**再点一次麦克风按钮可停止**并提交已有转写
- `not-allowed` / `service-not-allowed` → “没有麦克风权限，请在浏览器设置中允许后重试。”；`no-speech` → “没有听清，请再试一次。”；其他错误 → “语音识别没有成功，请重试。”
- 通常需要 HTTPS（公网地址）或 localhost 才能使用麦克风；局域网 HTTP 浏览器可能不暴露该 API，此时按钮保持隐藏；也可以使用安装了原生语音的新版 App

### 原生壳内不启用 Web Speech

`canUseVoiceInput()` 的逻辑是：只要 `window.DSHPocket` 存在，就只看它是否提供 `startVoiceInput`。所以旧版原生壳（没有新方法）不会误显示浏览器语音按钮；更新 App 后自动使用原生语音。

## 局限

- 语音识别可用性取决于手机系统：Android 需要系统有可处理 `ACTION_RECOGNIZE_SPEECH` 的语音服务（不同厂商差异较大）；iOS 需要允许语音识别与麦克风权限、有可用识别语言/网络
- 当前仅设中文/系统语言的默认识别，不提供手动切换识别语言；不显示多候选结果
- 识别结果只是转成文字填入输入框，不保留音频、不自动发送；最终语义与发送仍由用户确认
- 语音音频由系统语音识别服务处理（Android 系统 Recognizer、iOS Apple Speech）；DSH Pocket 本身不上传音频，也不改变系统的隐私设置

## 验证

- `tools/tests/voice.test.mjs`：**5 voice input checks passed**
  - 输入框旁隐藏的语音按钮、麦克风图标、监听样式与状态 footer
  - Web 层：原生桥优先、浏览器 SpeechRecognition 回退、插入到草稿、错误提示与监听状态
  - Android：`RecognizerIntent.ACTION_RECOGNIZE_SPEECH`、`EXTRA_RESULTS`、`startVoiceInput` 桥接、180 秒等待、不新增 `RECORD_AUDIO` 权限
  - iOS：两个权限说明 key、Speech 授权、麦克风权限、`AVAudioEngine.installTap`、部分/最终结果、`onResult` 回调、`PocketViewController` 桥接与页面 case
- Android APK v1.2.10 (versionCode 19) 编译打包成功；iOS GitHub Actions 构建结果见主 README 验证记录
- 本轮环境未能运行 Edge 手机视口自动化，也未在真机上实际说一句话测试；需更新 App 后在 Android/iOS 上各验证一次（含拒绝权限、取消、识别为空、编辑后发送）
