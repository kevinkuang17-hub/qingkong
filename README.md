# 晴空电视
## 启动
安装 Docker Engine 与 Docker Compose v2，在服务器执行
```sh
git clone https://github.com/kevinkuang17-hub/qingkong.git
cd qingkong
./deploy.sh
curl -fsS http://127.0.0.1:18081/api
docker compose ps
```
本机打开 http://127.0.0.1:18081/ ，页底点击高清播放测试。空配置返回 [] 正常。只有 Nginx 绑定宿主机回环端口，后端 3000 不映射。端口冲突可在 .env 中设置 TV_PORT=18082。
远程使用推荐在个人电脑执行 ssh -N -L 18082:127.0.0.1:18081 用户名@服务器IP ，保持连接并打开 http://127.0.0.1:18082/ 。
若需局域网访问，在 .env 中设置 TV_BIND=服务器局域网IP，重新执行 docker compose up -d，限制安全组仅允许可信来源。公网域名请将 DNS 指向服务器，用已有 HTTPS 网关代理至 http://127.0.0.1:18081 ，使用独立域名根路径，关闭代理缓冲并设置访问保护。示例 Caddyfile 如下
```
tv.example.com {
    reverse_proxy 127.0.0.1:18081
}
```
替换域名并在主机开放 80/443，Caddy 自动申请证书。该示例仅提供 HTTPS，访问控制需自行配置。不要对外开放后端 3000 端口。
首次使用先将 sources.example.json 复制为 sources.json，修改 sources.json 后等待后台检测 。排障用 docker compose logs --tail 80 ，停止用 docker compose down 。无 Docker 时可用 Node.js 22 执行 node server.mjs，直接监听 0.0.0.0:3000，不包含 Nginx。

## 接入
所有频道仅通过本站播放，未配置的频道显示待接入。底部高清测试使用本地 FFmpeg 生成的无声测试图，经独立回环服务器和反向代理播放。它用于验证传输和解码，不代表电视信号源的清晰度。

仅在获得相应地区、终端及期限的授权后编辑 sources.json，保存后自动加载。示例中的地址和时间需替换。
```json
{"cctv1":{"url":"https://media.example.org/channel/main.m3u8","until":"2027-01-01T00:00:00Z"}}
```
频道键为 cctv1 至 cctv17、jade、pearl、rthk31、macau、info、gdsports（广东体育）。/api 只返回有效频道编号。/live/频道键.m3u8 代理标准 HLS，重写同源子清单、URI 属性和分片，支持单范围请求。上游须使用可信 HTTPS 独立媒体域名，不接受跨源或跳转，不转发浏览器凭据。到期拒绝新请求，已缓存数据仍可能播放。手动切换依赖 hls.js 及多档源，原生 HLS 由浏览器控制。
## 上线前
本版本用于个人试播。尚无地区和节目级鉴权、DRM、自动主备切换、节目单及运营后台。公开部署前需按授权补齐访问控制、HTTPS、限流、出口网络限制与监控。不要把受限内容通过预览对外分发。
## 素材
hls.js 1.6.13 随附 LICENSE-hls。封面来自 https://images.unsplash.com/photo-1508804185872-d7badad00f7d 。

## 复用现有反向代理
默认仅绑定 127.0.0.1:18081，容器的 80 端口不会占用主机 80 或 443。若端口冲突，在项目 .env 中配置 TV_PORT=19090，再执行 ./deploy.sh，代理目标同步修改。已有宿主机 Nginx 或宝塔可为独立子域名配置证书，在该站点的 server 中使用以下 location，保留其他站点配置。

```nginx
location / {
    proxy_pass http://127.0.0.1:18081;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 60s;
}
```

如果现有代理运行在独立 Docker 容器中，可将代理容器加入 qingkong-tv_default 网络，使用 http://qingkong-tv-web-1:80 作为上游。重建代理时需要保留该网络连接。更新项目时在仓库目录执行 git pull --ff-only && ./deploy.sh && docker compose restart app web 。本地 sources.json 和 .env 已排除在 Git 之外，不要提交凭据。

## 处理端口冲突

宿主机已有反向代理时执行 `./deploy.sh --auto-port`。该选项限定本机访问，保留可用端口，遇到占用则依次尝试 19090 至 19100，将成功的 TV_BIND 和 TV_PORT 保存到 .env。运行 `docker compose port web 80` 查看实际地址。使用现有 HTTPS 站点转发到脚本输出的 Web 地址。Cloudflare 回源到已有站点的 HTTPS 443，避免直接指向本机回环端口。若代理也在 Docker 内，按上方网络方案连接。

## Cloudflare 独立 HTTPS 回源与自动续签

可选方案，适合主机 80 和 443 已占用。以 root 执行 `./setup-https.sh tv.example.com`，按提示输入邮箱和 Cloudflare API Token。授权仅限所属区域的 Zone DNS Edit 和 Zone Read。令牌保存在 /etc/qingkong/cloudflare.token，勿提交到 Git。后续执行 ./https.sh 启动或更新。Traefik 使用 DNS-01 自动申请及续签 Let's Encrypt 证书，保留 acme 命名卷和令牌。不要执行 down -v。

防火墙和云安全组允许 Cloudflare 来源访问 TCP 19443。DNS 橙云指向源站，Origin Rules 仅对该主机名覆盖目的端口 19443，保持 Host 和 SNI 不变。对该主机名启用 Full (strict)，避免改动其他站点。浏览器仍访问标准 HTTPS。若需更换回源端口，在 .env 设置 TLS_PORT，并同步修改规则和防火墙。
检查签发日志用 docker compose -f compose.yaml -f compose.tls.yaml logs --tail=50 edge 。用 curl --resolve tv.example.com:19443:127.0.0.1 https://tv.example.com:19443/api 验证证书及源站，替换两处域名。启动完成不代表证书已签发。

## 站内播放、批量接入与监测

升级旧版请在项目目录执行 git pull --ff-only 和 docker compose restart app。现有 HTTPS 网关及端口保持不变。配置文件只放在自己的服务器上，切勿提交带密钥的地址。页面下方「频道监测」和 /api/status 展示公开状态及按设备本地时间显示的检查记录，不含源地址。docker compose logs --tail=80 app 可查看状态变化。

### 一次性导入
使用管理员信任的 M3U 频道列表（非 HLS 分片清单）或 JSON 对象。优先按 tvg-id 匹配，建议用上文中的频道键。未知频道跳过，重复频道或格式错误拒绝写入。时间请改为真实授权到期时刻。示例域名仅用于说明格式。

```text
#EXTM3U
#EXTINF:-1 tvg-id="gdsports",广东体育
https://media.example.org/guangdong/main.m3u8
#EXTINF:-1 tvg-id="cctv5",CCTV-5 体育
https://media.example.org/sports/master.m3u8
```

```sh
./import.sh /root/tv.m3u 2027-12-31T23:59:59+08:00
./import.sh /root/tv.m3u 2027-12-31T23:59:59+08:00 --apply
```

首条预览，第二条合并并覆盖同名频道，旧文件备份为 sources.json.时间戳.bak。JSON 可采用上文 sources.json 格式。删除本地条目后会使用订阅中的同名频道。本地配置优先于订阅，定期变化的地址请只放在订阅中。

### 持续同步
在项目目录新建 subscription.json，示例配置如下。只允许可信的独立媒体域名，origins 填写精确 HTTPS 源站，不含路径或末尾斜杠。请勿添加内网地址或使用不可信的订阅。URL 中的密钥仅保存在服务器端。按实际情况限制文件读取权限。

```json
{
  "url": "https://provider.example.org/channels.m3u",
  "origins": ["https://media.example.org"],
  "until": "2027-12-31T23:59:59+08:00"
}
```

后台约每 3 秒检查本地文件，每 30 秒重新获取订阅和探测正常线路，网页每 5 秒刷新状态。网络超时或批量探测会增加延迟。订阅支持 M3U 或同格式 JSON，单频道到期时间不能超过订阅截止时间。返回空 JSON 对象可清空订阅频道。删除 subscription.json 可关闭订阅。订阅请求失败时暂用内存中的上次成功结果，到期失效，重启后重新拉取。

地址改变时先探测新源。若新源不可用且旧源仍有效、可达，同一进程内暂时沿用旧源。更新成功后正在观看的播放器自动重连，可能短暂停顿。监测只检查首个变体和一段媒体数据能否读取，无法判断节目内容、画面是否冻结或版权提示。健康检查可能产生流量。不会自行发现供应商没有发布的新地址。
