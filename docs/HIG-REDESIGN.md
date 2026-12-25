# DSH Pocket 移动端 HIG 改造记录

范围：iPhone 原生 WKWebView 壳、共享手机 Web 界面（Android 同样使用），以及 Android 壳的缩放/系统深浅色适配。配对中心是电脑端管理页面，不在本次移动端 HIG 改造范围内。

## Design review（改造前）

**Summary — Needs work.** 信息架构是清楚的（工作区分组、会话行、可恢复的错误状态），但可访问性有阻断项，视觉层依赖渐变、随机工作区颜色和大阴影，且系统外观/字号适配不完整。

### Critical

- **禁止缩放**：`index.html` 的 viewport 写了 `maximum-scale=1`；Android WebView 同时 `setSupportZoom(false)`、`setTextZoom(100)`。违反可访问性最低要求。→ Fix：移除 viewport 的最大缩放限制，Android 开启缩放、去掉固定 textZoom，手机字号全部改为 `rem`。
- **强制浅色**：`color-scheme` 只有 `light`，iOS `SceneDelegate` 写死 `overrideUserInterfaceStyle = .light` 和旧奶油色，Android 也只有 Light 主题。→ Fix：加入完整语义 token 的浅色/深色两套值、`外观：跟随系统 / 浅色 / 深色`，iOS 改为系统语义色并移除强制浅色，Android 增加 `values-night`。
- **低对比度小字**：旧 `--faint #9eaca7` 在旧背景 `#f4f1e9` 上只有 **2.09:1**，旧 `--muted #778a84` 为 **3.23:1**，输入框 placeholder `#a2b0ab` 在 `#fcfbf7` 上为 **2.17:1**，低于普通文字的 4.5:1。大量 9.5–10.5px 的辅助文字同时使用了这些颜色。→ Fix：重新定义并实测 42 组浅/深色文字/背景组合，全部 ≥ 4.5:1。

### High

- **触控目标不足 44pt**：旧回到按钮/设置按钮 35–40px，筛选 chip 34px，停止按钮 34px，发送按钮 41px，新对话按钮 43px。→ Fix：所有可见按钮最小 44×44 CSS px，主要按钮 48–52px。
- **只用颜色/装饰表达分组**：工作区图标按 hash 分配 5 种随机色，没有语义。→ Fix：所有工作区统一使用 accent 淡底；颜色只保留「accent = 操作/选中」「running/amber = 进行中或警示」「danger = 破坏性操作」。
- **硬编码颜色**：旧样式处处出现固定 hex / rgba，无法支持暗色或增强对比。→ Fix：所有组件颜色都走 CSS 变量；组件规则里没有字面 hex 或 rgba。
- **过重的卡片与装饰**：每行一个带阴影的独立卡片、顶部径向渐变色块、虚线轨道和英文大写 kicker，与任务无关的装饰占据层级。→ Fix：分组内改为 iOS inset grouped 列表（单一表面 + 分隔线），删除渐变装饰，保留一个安静的品牌 teal 和一个运行中琥珀点作为签名元素。
- **文案过时**：配对页仍写「连接只经过你自己的 Wi-Fi」，与实际 FRP 公网访问不一致。→ Fix：改为「只经过你自己的网络或私有 FRP 网关，不经过第三方云端中转」。

### What works（保留）

- 工作区分组 + 可折叠、会话数/运行中数量、搜索匹配数与「运行中」筛选逻辑；
- 连接页的领域步骤（先打开电脑配对中心 → 输入地址/配对码）、私密说明与配对凭证保存在本机的透明承诺；
- 会话中的日期分隔、运行中状态、发送模式切换、错误恢复按钮和重连提示。

## Token scheme（改造后）

UI 结构为**浅灰分组背景 + 白色/深灰 inset surface + 细分隔线 + 大标题**；标题 `34px/700`，正文 `17px`，辅助 `13–15px`，最小可见文字 `11px`；所有字号使用 `rem`。签名元素是品牌 teal 的文件夹图标与一个只在运行中出现的小琥珀点；不再使用随机色。

关键对比度（sRGB 相对亮度，WCAG 普通文字门槛 4.5:1）：

| 用途 | 浅色 | 深色 |
|---|---|---|
| 正文 `text` / `bg` | 15.25:1 | 19.29:1 |
| 次要文字 `text-2` / `surface` | 9.12:1 | 10.10:1 |
| 三级文字 `text-3` / `surface` | 5.99:1 | 6.09:1 |
| 强调色文字 `accent` / `bg` | 4.73:1 | 11.29:1 |
| 实心按钮 `on-accent` / `accent-strong` | 6.54:1 | 5.26:1 |
| 运行中 `running` / `running-bg` | 5.64:1 | 7.58:1 |
| 破坏操作 `danger` / `surface` | 5.47:1 | 6.10:1 |
| 代码标签 `code-muted` / `code-bg` | 5.32:1 | 4.98:1 |

`node tools/check-contrast.mjs` 实测：**42 组浅/深色组合全部 PASS**；浅色最低 4.73:1，深色最低 4.98:1。

## 逐文件改动

- `plugin/public/styles.css`：以语义 token 重写；浅色/深色两套值、系统 `prefers-color-scheme` 回退、系统字体栈、`rem` 字号、44px 触控、inset grouped 会话列表与输入栏、暗色 code/markdown、hover/focus-visible、reduced-motion。组件规则中没有字面 hex/rgba。
- `plugin/public/index.html`：viewport 允许缩放、`color-scheme: light dark`、配对页文案与装饰精简；设置面板新增「外观」三分段。
- `plugin/public/app.js`：主题偏好持久化（`dshpocket.theme.v1`）、`data-theme` 写入 `<html>`、`theme-color` meta 跟随、系统深浅变化监听、设置面板选中态/ARIA 同步。
- `ios/DSHPocket/PocketViewController.swift`：背景改用 `UIColor.systemGroupedBackground`；状态栏随深浅切换；移除奶油色常量。
- `ios/DSHPocket/SceneDelegate.swift`：窗口背景改系统分组色、动态 teal tint；移除 `overrideUserInterfaceStyle = .light`。
- `android/app/src/main/java/cn/dsh/pocket/MainActivity.java` 与 `res/values*/`：背景/tint 同步到新 token；增加 `values-night` 黑色背景与深色系统栏；开启 WebView 缩放并移除强制 `textZoom(100)`。
- `tools/check-contrast.mjs`：可重复的对比度门槛（失败退出码 1）。
- `tools/hig-audit.mjs`：在移动视口实测缩放开关、字号、按钮 44×44、可访问名称、主题切换、系统外观跟随、无 JS/console 错误；输出浅色/深色设置截图。

## 验证

- `node tools/check-contrast.mjs` → 42/42 PASS。
- `node tools/hig-audit.mjs` → PASS；最小可见文字 11px；所有可见按钮最小 44px 高；浅/深主题切换、持久化、跟随系统均通过；无 JS/控制台错误。
- `node tools/workspace-flow.mjs`、`tools/ui-flow.mjs`（含公网 HTTPS）、`tools/file-flow.mjs`、`tools/ios-bridge-flow.mjs`、`tools/path-prefix-flow.mjs` → PASS。
- `tools/tests/bridge.test.mjs` → 19 项 PASS。

## 尚无法在本机验证 / 取舍

- 真机 iOS 的 Dynamic Type、VoiceOver 播报与触感未在实体 iPhone 上实测；本次做了 `rem` 基础、iOS `-apple-system-body` 支持检测、允许缩放、语义 ARIA 与 44px 目标。iOS 原生包需要由 macOS Actions 构建验证编译。
- 分段控件高度取 44px（大于 Apple 默认 32pt），是为满足触控目标要求而做的取舍。
- 保留品牌 teal 作为 accent（并非系统蓝）；HIG 允许自定义 tint，只要语义、对比度和状态表达一致。
- 已经安装的 v1.1.2 及更早的 iOS 原生壳会把系统外观强制为浅色；要使用「跟随系统」深色与原生系统栏适配，需要安装 v1.1.3 或更新（当前为 v1.1.4）的原生包。Web 界面的「外观 → 深色」在旧壳中仍可立即生效。
