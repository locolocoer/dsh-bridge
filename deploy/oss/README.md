# DSH Pocket 的阿里云 OSS 发布

DSH Pocket 的公开分发已接入现有 `fryappstore` OSS（地域 `oss-cn-beijing`），前缀 `dsh-pocket/`，公共基址：

```text
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket
```

## 稳定入口（不要写死版本目录）

| 用途 | 地址 |
|---|---|
| 第三方软件源 JSON（轻松签 / 全能签 / AltStore 导入源） | <https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/software-source.json> |
| iOS 最新版元数据 JSON | <https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/ios-latest.json> |
| Android 最新版元数据 JSON | <https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/android-latest.json> |
| 软件源图标（512×512 PNG） | <https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/icon-512.png> |
| 版本快照 JSON（当前 1.2.10） | <https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/software-source.json> |

> 官方 Apple App Store 没有可填写的静态 JSON 安装源，DSH Pocket 也没有上架 App Store（未签名、无 App Store Connect 记录）。这里的“App Store JSON”是第三方应用商店/软件源使用的 JSON，和现有 Nasdaq100 的 `software-source.json` 同一套约定。官方查询 JSON `https://itunes.apple.com/lookup?bundleId=cn.dsh.pocket&country=cn` 目前为 `resultCount: 0`。

## 当前版本 v1.2.10 的文件

```text
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/DSH-Pocket-Android-1.2.10.apk.zip
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/DSH-Pocket-Android-1.2.10.apk
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/DSH-Pocket-iOS-1.2.10-unsigned.ipa.zip
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/DSH-Pocket-iOS-1.2.10-unsigned.ipa
https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket/v1.2.10/DSH-Pocket-iOS-1.2.10-unsigned.ipa.bin
```

阿里云 OSS 默认域名禁止直接下载 `.apk` / `.ipa`，所以：

- 手动下载使用 `.apk.zip` / `.ipa.zip`，解压后得到原始安装包；
- iOS 第三方软件源读取 `apps[0].downloadURL`，指向与 IPA 同字节的 `.ipa.bin`；
- 原始 `.apk` / `.ipa` 仍归档在同一版本目录中，但通过 OSS 默认域名直接访问会返回 400/403。这是 OSS 的策略，不是文件缺失。

当前版本哈希：

| 文件 | 大小 | SHA-256 |
|---|---|---|
| Android APK | 312,511 | `0ee0cb397b7a55e852931323dfb02701647a3ec77b58438170ce68c371a17ef1` |
| iOS 无签名 IPA | 464,403 | `9963905517242353d31673b8935822a789ae75467f19adbf35afd552baa3d9a0` |
| Android ZIP 包装 | 305,966 | `e221bfbe4a7ca3718b2e70bd04600938d4ba380fc4959ef7e6a35bc37f218626` |
| iOS ZIP 包装 | 463,209 | `b9a723d70a5507d05b5b20d6daf12508d97cdfa7bf5cc76dfc978301d69eb42b` |

`software-source.json` 同时提供：

- `apps` 数组与 `app` 单数别名（ESign / 轻松签 / 全能签风格）
- `apps[0].versions`（AltStore / SideStore 嵌套版本）
- `platforms.ios` / `platforms.android`（手动 ZIP 下载地址、包内文件哈希、最低系统版本）
- `releases`（发行历史）
- `feeds`（iOS/Android/统一软件源的稳定地址）
- 20 张 OSS 截图（`dsh-pocket/screenshots/`，包含工作区分组、深色设置/列表、聊天文件卡片、文件预览、输入框附件/发送后的图片与文件/会话附件查看器、权限模式、完全权限确认、手机审批、同一行的权限与排队发送、设置里的账号额度、输入框的模型与推理胶囊、模型选择面板和推理等级面板）

`signed: false` 是预期值：iOS IPA 未签名，导入第三方源后由轻松签/全能签/AltStore 等工具用用户自己的 Apple ID 重签；Android APK 使用本站自签名证书。

## 发布方式

新增的工作流 [`.github/workflows/oss-release.yml`](../../.github/workflows/oss-release.yml) 在以下时机运行：

- 推送 `oss-v*` 标签（例如 `oss-v1.2.10`），版本从标签读取；
- 手动 `workflow_dispatch`，填写 `version`。

流程：

1. 读取仓库 `dist/` 中已经由 `ios-unsigned.yml` 构建/验证过的 IPA 与 Android APK；
2. 校验 IPA 无签名/bundle/版本/arm64；
3. `deploy/oss/build_oss_release.py` 生成 `upload-oss/`：
   - `.apk.zip`、`.ipa.zip`、`.ipa.bin`、`.sha256` 校验文件；
   - `icon-512.png`、`screenshots/`；
   - 根目录与 `v<version>/` 下的 `software-source.json`、`ios-latest.json`、`android-latest.json`；
4. 用固定版本 ossutil v1.7.18 上传到 `oss://fryappstore/dsh-pocket/`；
5. `deploy/oss/verify_oss_release.py` 从公网回读全部 JSON 与 ZIP/IPA/APK，逐项校验大小/SHA-256/ZIP 内文件，以及统一软件源的字段一致性。

发布记录：`oss-v1.2.10` 标签的 [run 51974643057](https://github.com/locolocoer/dsh-bridge/actions/runs/51974643057) 全步骤成功，OSS 回读校验全部通过。仓库 `locolocoer/dsh-bridge` 的 `OSS_ACCESS_KEY_ID` / `OSS_ACCESS_KEY_SECRET` Secrets 已更新为当前有效、可写入 `fryappstore` 的凭据（值不记录在本文件）。

本地构建并校验（不联网上传，用临时 HTTP 服务充当 OSS）：

```powershell
python deploy/oss/build_oss_release.py --version 1.2.10 --dist dist --out upload-oss-test
# 在另一个终端对 upload-oss-test 启动静态 HTTP 服务，然后：
python deploy/oss/verify_oss_release.py --version 1.2.10 --base-url http://127.0.0.1:8080
```

线上回读校验：

```powershell
python deploy/oss/verify_oss_release.py --version 1.2.10 --base-url https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket
```

## 下一次发版

1. 按根 README 的流程升版本（Android/IPA/文档一致），推送新 `ios-vX.Y.Z` 标签，让 `ios-unsigned.yml` 构建并发布 GitHub Release；
2. 把新 IPA 放入 `dist/DSH-Pocket-iOS-X.Y.Z-unsigned.ipa`、新 APK 放入 `dist/DSH-Pocket-Android-X.Y.Z.apk`；更新 `deploy/oss/build_oss_release.py` 里读到的版本号（来自 `android/app/build.gradle`、`ios/project.yml`）与 `tools/verify-ios-ipa.py` 的预期值；
3. 推送 `oss-vX.Y.Z` 标签（或手动运行 `Publish OSS release` 并填版本）；
4. 等 workflow 成功后，下载 `software-source.json` 确认 `latestVersion`、`apps[0].version`、`platforms` 已更新。

> 当前生成器每次发布当前版本，不自动合并历史 `releases`；如需要保留多个发行历史，可按 Nasdaq100 的 `.github/scripts/build-software-source.py` 合并 OSS 现有 `software-source.json` 后再发布。
