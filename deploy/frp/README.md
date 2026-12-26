# 用 FRP 让 DSH Pocket 公网远程访问

适用场景：**frps 在你的公网服务器上，frpc 在运行 DSH 的 Windows 电脑上，手机在 4G/5G 或任意 Wi-Fi**。手机不需要和电脑在同一个 Wi-Fi。

```text
手机 (HTTPS)
   │  https://dsh.example.com/api/...
   ▼
frps 公网服务器 :443 (vhostHTTPSPort，按域名路由)
   │  frp 加密控制隧道
   ▼
电脑 frpc + https2http 插件 (用你的证书在本机终止 TLS)
   │  http://127.0.0.1:47821
   ▼
DSH Pocket 桥接「公网 API 端口」 ──► 本机 DSH
```

另有一个**管理/配对端口 `127.0.0.1:47822`**，只在本机回环地址监听，**绝不经过 FRP**。

## 当前实际部署（2026-12-25 已生效）

**公网入口：<https://fdx.flyingfry.cc/dsh-pocket>**

复用现有网关的 `fdx.flyingfry.cc` Nginx HTTPS 证书与 fnOS frpc，**没有新申请域名/证书，也没有改 frps 主配置**：

```text
手机 → https://fdx.flyingfry.cc/dsh-pocket/...
  → 47.97 Nginx 443（fdx vhost，TLS 终止）
  → /dsh-pocket/ location 剥离前缀 → http://127.0.0.1:8900（frps remotePort）
  → fnOS frpc 0.72.0（dsh-pocket 代理）
  → 192.168.31.199:47821（本机 DSH Pocket 公网 API；不是 47822）
```

实际改动（均可回滚）：

| 位置 | 改动 | 备份 |
|---|---|---|
| fnOS frpc | 新增 `[[proxies]] name="dsh-pocket" type="tcp" localIP="192.168.31.199" localPort=47821 remotePort=8900`，`frpc verify` 后热重载生效 | `/var/apps/frpc/shares/frpc/default/frpc.toml.bak-dsh-20261225033235` |
| 47.97 Nginx | `fdx.flyingfry.cc` HTTPS vhost 新增 `location = /dsh-pocket`（301 到 `/dsh-pocket/m/`）和 `location ^~ /dsh-pocket/`（`proxy_pass http://127.0.0.1:8900/`）；其余路径仍走原 8899 | `/www/server/panel/vhost/nginx/fdx.flyingfry.cc.conf.bak-dsh-20261225033235` |
| 47.97 防火墙 | 新增 `dsh-pocket-port-guard.service` + iptables 规则 `INPUT -p tcp --dport 8900 ! -i lo -j DROP`，只允许回环（Nginx）访问 8900 | 可 `systemctl disable --now dsh-pocket-port-guard.service` 撤销 |
| 本机 | `%USERPROFILE%\.dsh\dsh-pocket\public-url.txt` = `https://fdx.flyingfry.cc/dsh-pocket`，配对中心默认选择公网地址 | 可用 `tools\set-public-url.ps1 -Clear` 清除 |

已验证：

- 公网 `https://fdx.flyingfry.cc/dsh-pocket/api/health` → 200 `"ok":true, "version":"1.2.10", "remoteAccess":true`（从独立外部网络也返回 200）
- 公网 `/dsh-pocket/pair`、`/dsh-pocket/api/admin/info` → 404；本机管理端口 `127.0.0.1:47822` 工作正常且未暴露
- 公网 `/dsh-pocket/m/` → 200；原站点 `https://fdx.flyingfry.cc/api/trpc/ping` → 200，未受影响
- 直连 `http://47.97.161.115:8900/api/health` → 超时（被 iptables 限制为仅回环）
- 用真实手机视口通过公网 HTTPS：配对 → 新建会话 → 发送消息 → 收到 `pocket-ok`；测试设备已撤销

回滚命令（在 47.97 上）：

```bash
cp -a /www/server/panel/vhost/nginx/fdx.flyingfry.cc.conf.bak-dsh-20261225033235 \
      /www/server/panel/vhost/nginx/fdx.flyingfry.cc.conf
/www/server/nginx/sbin/nginx -t && systemctl reload nginx
systemctl disable --now dsh-pocket-port-guard.service
```

并在 fnOS 上恢复 `frpc.toml.bak-dsh-20261225033235` 后执行 `/var/apps/frpc/target/app/frpc reload -c /var/apps/frpc/shares/frpc/default/frpc.toml`。

> 下面第 1 部分起是**通用/换域名**的配置指南（例如以后给 DSH Pocket 单独分配域名 + `https2http`）。当前已生效的是上面的现有网关路径前缀方案。

## 先看安全红线

1. **只把 TCP 47821（或电脑上桥接实际使用的公网 port）通过 FRP 暴露出去，永远不要把 47822 映射到公网。**
2. 公网必须使用 **HTTPS**（推荐 FRP `https2http` 插件，见下文）。不要用 `type = "tcp"` 或 `type = "http"` 把 47821 的明文 HTTP 直接暴露到公网：Bearer 设备令牌、会话内容、发送的消息都会明文传输。
3. 不要在路由器上做 47821/47822 的端口转发来替代本方案；公网请走 HTTPS + FRP。
4. FRP 自身的 `auth.token`、TLS 证书私钥不要提交到 Git，也不要发给别人。
5. 手机端 App 里如果曾用局域网地址配对，请断开后用“公网”地址重新配对，否则它仍会去连旧的局域网 IP。

## 前置条件

- 一台有公网 IP 的服务器，已运行 **frps**（建议 frp v0.52 及以上，使用 TOML 配置）。
- 一个指向服务器的域名，例如 `dsh.example.com`，以及该域名的有效 TLS 证书（`fullchain.pem`、私钥 `privkey.pem`）。证书文件的 SAN 必须包含该域名，证书链要完整。
- 服务器 frps 的 `vhostHTTPSPort`（通常为 `443`，也可用 `8443` 等）已启用，并在服务器防火墙/云安全组放行。
- 电脑上可运行 `frpc.exe`（从 <https://github.com/fatedier/frp/releases> 下载对应版本）。frpc 与 frps 版本尽量一致。
- DSH 正在运行，DSH Pocket 桥接插件已启用。

> FRP 官方 `https2http` 示例：<https://gofrp.org/zh-cn/docs/examples/https2http/>。  
> 在该模式下，frps 通过 SNI 识别域名并把连接转发给 frpc 的 `https2http` 插件，证书由 **frpc 所在电脑** 加载，本机完成 TLS 终止后再回源到 `127.0.0.1:47821`。

## 第一步：服务器 frps

在你的服务器 `frps.toml` 中确保启用 HTTPS 虚拟主机端口（不要覆盖已有配置）：

```toml
# 示例：加到已有 frps.toml；若已有 vhostHTTPSPort，请沿用你现有的值
vhostHTTPSPort = 443
```

如果 443 已被占用，可以改为 `8443`，并在防火墙/安全组放行该 TCP 端口；之后手机访问的 URL 会带端口（例如 `https://dsh.example.com:8443`）。

修改后重启 frps（例如 `systemctl restart frps`）。**不需要**把 47822 或 47821 在 frps 上额外开 TCP 端口。

## 第二步：电脑 frpc

复制 [`frpc.toml.example`](frpc.toml.example) 为 `frpc.toml`，然后修改：

```toml
serverAddr = "服务器公网 IP 或域名"
serverPort = 7000
auth.method = "token"
auth.token = "你的 frps auth.token"

[[proxies]]
name = "dsh-pocket-https"
type = "https"
customDomains = ["dsh.example.com"]

[proxies.plugin]
type = "https2http"
localAddr = "127.0.0.1:47821"
crtPath = "C:/frp/certs/dsh.example.com/fullchain.pem"
keyPath = "C:/frp/certs/dsh.example.com/privkey.pem"
hostHeaderRewrite = "127.0.0.1"
```

要点：

- `localAddr` 必须是 DSH Pocket 桥接的**公网 port**，默认 `127.0.0.1:47821`。如果 47821 被占用，桥接会顺延端口；查看 `%USERPROFILE%\.dsh\dsh-pocket\runtime.json` 里的 `port`。
- `customDomains` 和证书域名必须匹配。
- `crtPath` / `keyPath` 指向**运行 frpc 的电脑上**的证书，不是服务器上的证书。Windows 路径建议写正斜杠 `/` 或双反斜杠。
- `type = "https"` 与 `[proxies.plugin] type = "https2http"` 必须成对使用。不要改成 `tcp`。
- 若你的 frps 配置要求 FRP 控制连接也加密，可加 `transport.tls.enable = true`（按你的 frps 配置为准）。

在电脑上启动 frpc：

```powershell
.\frpc.exe -c .\frpc.toml
```

确认日志里 `dsh-pocket-https` 启动成功（`start proxy success`）。

## 第三步：验证公网入口和安全边界

在任意能上网的终端执行（把域名换成你的）：

```powershell
# 1) 公网健康检查：应返回 {"ok":true,...}
curl.exe -sS https://dsh.example.com/api/health

# 2) 下面两个必须返回 404（管理面绝不能出现在公网）
curl.exe -sS -o NUL -w "pair=%{http_code}`n" https://dsh.example.com/pair
curl.exe -sS -o NUL -w "admin=%{http_code}`n" https://dsh.example.com/api/admin/info
```

第 2 项即使有人在公网请求里伪造 `Host: 127.0.0.1`，仍会得到 404：桥接的公网监听端口上根本没有注册 `/pair` 和 `/api/admin/*` 路由，管理面在另一个只监听 `127.0.0.1:47822` 的 HTTP 服务上。

## 第四步：把域名写入配对中心

在电脑上运行：

```powershell
powershell -ExecutionPolicy Bypass -File tools\set-public-url.ps1 -Url https://dsh.example.com
```

（如果使用了非 443 端口：`-Url https://dsh.example.com:8443`。清空用 `-Clear`。）

然后刷新电脑上的配对中心：<http://127.0.0.1:47822/pair>。

你会看到：

- 公网入口已启用的绿色提示；
- “电脑的网络地址”默认选中 **公网 · dsh.example.com**；
- 二维码和配对链接都改为 `https://dsh.example.com/...` / `dshpocket://pair?url=https%3A%2F%2Fdsh.example.com...`。

在电脑旁时用手机扫描“公网”二维码，或把配对链接/配对码发到手机，在 App 里手动填 `https://dsh.example.com` 与配对码。**局域网选项仍保留**，用于在家直连。

配对成功后，把手机 Wi-Fi 关掉用移动网络，打开 App：

- 能读到会话列表和消息；
- 能发送消息并看到 DSH 的回复（可以发一条“请只回复 frp-ok”测试）。

如果之前用局域网 IP 配对过：在 App 设置里断开，或先在配对中心“移除”旧设备，然后用**公网**地址重新配对。一个手机设备的令牌是同一份，但 App 里保存的服务器地址是配对时选择的那个。

## 为什么是安全的

- **公网端口只提供必要的客户端 API**：`/api/health`、`/api/pair`、已认证的会话 API、`/m/*` 手机界面。`/pair`、`/api/admin/*` 在公网端口上一律 404。
- **管理面独立在 `127.0.0.1:47822`**：只监听本机回环地址，并额外校验 Host 为回环地址、写操作要求 `X-DSHP-Admin: 1`，不返回任何 CORS 头。FRP/反向代理把公网请求从本机回环转发进来也碰不到它。
- **公网传输走 HTTPS**：`https2http` 在电脑本机终止 TLS，手机校验证书；Bearer 设备令牌和消息不会在外网明文出现。
- **配对码**：8 位、约 40 bit 随机、默认 10 分钟、成功一次即失效；错误尝试限速。公网经 FRP 进来时所有连接都来自回环，限速会合并为全局限制，更保守。
- **设备令牌**：256-bit 随机、每设备独立、服务端只存 SHA-256 摘要、可随时在配对中心撤销。

## 常见问题

- **访问域名 404 / no route**：域名没解析到服务器、frps 没开 `vhostHTTPSPort`、frpc 没运行、或 `customDomains` 拼错。
- **502 / 无法连接本地服务**：frpc 的 `localAddr` 端口写错。看 `%USERPROFILE%\.dsh\dsh-pocket\runtime.json` 的 `port` 是否为 47821；若被占用则改成实际端口。
- **证书错误**：证书域名的 SAN 不含你的域名、用了不完整链（请用 fullchain）、证书与私钥不匹配。证书路径在电脑上，不在服务器上。
- **`https2http` 不识别**：frp 版本过旧。升级 frpc/frps 到 v0.52+（TOML 配置），或按你的旧版本把 `frpc.toml` 语法改成旧版 INI。
- **手机仍然是局域网连接**：重新扫描“公网”二维码，或断开后用公网地址重新配对。检查配对中心下拉框当前是否是“公网 · 域名”。
- **frps 上已经有 Nginx/Caddy 占用 443**：可让现有反代终止 TLS 并转发到 frps 的 HTTP vhost；或者给 frps 用另一个 `vhostHTTPSPort`。这属于服务器侧配置，按你现有环境调整。

## 当前状态

DSH Pocket 已按 `_deploy2/nasdaq100-ops/FRPS-OSS-IOS-RELEASE.md` 的现有 frps / fnOS frpc / Nginx 体系完成真实部署，入口为 <https://fdx.flyingfry.cc/dsh-pocket>。上面的独立域名 `https2http` 流程保留给换域名或重建网关时使用。
