# DSH Pocket 手机桥接

这个插件让手机通过同一 Wi-Fi 或公网 HTTPS（FRP / 反向代理）连接这台电脑上的 DSH。它只打开范围很窄的接口：

- 读取 DSH 可见的会话列表和消息历史；
- 向指定会话发送一条文本消息，可选择排队或立即发送；
- 停止正在运行的回复；
- 新建一个空白会话；
- 在手机端配对后，通过实时事件让界面自动更新。

## 打开配对中心

插件启用后，在这台电脑的浏览器打开：

`http://127.0.0.1:47822/pair`

如果 47822 已被其他程序占用，管理端口会顺延。请查看 DSH 日志里的 `[dsh-pocket] pairing page`，或打开工作目录中的 `打开配对中心.cmd`（它读取 `runtime.json` 中的实际地址）。

桥接使用两个独立监听端口：

- **公网/客户端端口 47821**：仅 `/api/health`、`/api/pair`、需要 Bearer 设备令牌的会话 API 和 `/m/*` 手机界面；**不提供 `/pair` 或 `/api/admin/*`**。FRP / 反向代理只映射这个端口。
- **本机管理端口 47822**：固定监听 `127.0.0.1`，提供配对中心 `/pair` 与 `/api/admin/*`；不映射、不暴露到公网。

配对中心只接受本机回环地址且 Host 为回环地址的请求。配对码 10 分钟内有效且只能使用一次。每台手机配对后得到独立令牌，可以随时在配对中心撤销。公网访问必须用 FRP `https2http` 或其它 HTTPS 终止方式，不能明文 HTTP 暴露 47821。

## 手机端

- Android：安装交付的 `DSH-Pocket-Android-1.2.12.apk`。
- iPhone：安装经 Apple ID 重签的 `DSH-Pocket-iOS-1.2.12-unsigned.ipa`（GitHub Release / Actions）。
- 其他情况：用手机浏览器扫描配对中心的“浏览器直接打开”二维码，或打开页面上的链接。

## 公网（FRP）远程访问

1. 在电脑上运行 `frpc`，用 FRP 的 `https` 代理 + `https2http` 插件把 `https://<域名>` 转到 `127.0.0.1:47821`（只映射 47821，不映射 47822）。
2. 运行 `tools\set-public-url.ps1 -Url https://<域名>` 写入公网地址。
3. 刷新配对中心，选择默认的“公网 · 域名”地址；二维码/链接会使用公网 HTTPS URL。手机用移动网络也能连接。
4. 验证：公网 `https://<域名>/api/health` 正常；`https://<域名>/pair` 与 `https://<域名>/api/admin/info` 必须返回 404。

完整的 `frpc.toml` 示例、服务器 `frps` 配置片段和排查步骤见仓库的 `deploy/frp/README.md`。

## 安全边界

- 应用层使用一次性配对码换来每设备独立令牌，保存的是令牌摘要。
- 桥接只监听明确需要的会话接口，不代理登录、凭据、文件读写、终端或任意 DSH API。
- 局域网 HTTP 只应在可信 Wi-Fi 使用；公网访问必须经 HTTPS（FRP `https2http` / 反向代理）。不要直接把 47822 管理端口或明文 47821 端口暴露到公网。
- 公网端口不注册任何管理路由（即使伪造 Host 也返回 404）；管理面只监听 `127.0.0.1:47822`。
- 发送消息会驱动 DSH 实际调用模型，并按你的 DSH 配置执行工具，请像操作桌面 DSH 一样谨慎。

## 配置

在 DSH 的 `cordis.patch.yml` 中覆盖 `dsh-pocket-bridge` 行的 `config`：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `port` | `47821` | 起始端口；被占用时自动尝试后续端口 |
| `portRetries` | `12` | 公网端口被占用时最多顺延多少个端口 |
| `adminPort` | `47822` | 本机管理/配对起始端口；始终只监听 `127.0.0.1`，不要通过 FRP 映射 |
| `adminPortRetries` | `12` | 管理端口被占用时最多顺延多少个端口 |
| `host` | `0.0.0.0` | 公网/客户端端口监听地址；改成 `127.0.0.1` 后局域网直连不可用，只能由本机 frpc/反代访问 |
| `publicUrl` | 空 | 公网 HTTPS 入口（如 `https://dsh.example.com`）；也可用 `tools\set-public-url.ps1` 写入 `public-url.txt` |
| `serverName` | 电脑主机名 | 手机端显示的电脑名 |
| `pairTtlMs` | `600000` | 配对码有效期，30 秒到 60 分钟 |
| `readTimeoutMs` | `30000` | 读取会话的超时时间 |
| `writeTimeoutMs` | `20000` | 发送消息的确认超时时间 |
| `stateDir` | `$DSH_HOME/dsh-pocket` | 已配对设备和预览缓存目录 |

## 数据位置

- `state.json`：已配对设备的令牌摘要和最近预览。不要把它提交到版本库。
- `runtime.json`：当前桥接端口和配对页面地址，用于本机启动脚本。
- `public-url.txt`：可选的公网 HTTPS 入口地址，供配对中心生成公网二维码。
