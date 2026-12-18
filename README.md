# 晴空电视

[原生 Android 和 iOS、扫码发布、观看权限及智能切换说明](mobile/README.md)

## 高清档位与线路优先级

升级沿用现有端口和 HTTPS 配置。执行 `git pull --ff-only origin main && docker compose restart app`。原生多档 HLS 源直接提供已有档位，默认自动选择。网站可手选，安卓需用原签名重新执行 `./build-android.sh`。iOS 工程提供最高分辨率设置，实际档位由系统自适应决定。手动改档在安卓和原生 Safari 上可能重新加载。请让反向代理对 /quality/ 和 /select/ 透传 Cookie 并关闭公共缓存。

单档源可选安装转码服务。执行 `./enable-hd.sh`，再重新打开频道。服务仅在内网运行，限制为 2 核与 768 MiB，最多同时两个处理任务。需要 Docker Compose v2、BuildKit 及 Alpine 仓库访问。执行 `docker compose --profile hd ps` 查看运行状态。转码与字幕分开启用，同时使用需额外 CPU 和内存。若要关闭，执行 `rm -f private/hd.enabled && docker compose --profile hd stop hd`。

仅对可缓存的 H.264 MPEG-TS 视频按需生成低于原片的档位。1080p 可生成 720p、540p、360p；720p 不会放大为 1080p。原生多档源按节目时间或相同分片序号及片长对齐。不同画质共享同一时间线和字幕，优先使用原生分片。服务繁忙、档位失效或对不齐时临时返回已缓存基础画面，实际画质可能不同于所选档。额外画质缓存全局上限 64 MiB。高分辨率分片超过原缓存限制时沿用普通代理。

每频道最多两个并行健康检查。首次检测到可用线路即可发布。相同优先级按近期失败次数与延迟选线，已工作的线路尽量不变。预热时优先选择不同主机，短期失败的备用线路降权 20 秒。后台频道监测显示当前播放窗口的画质列表及备用情况。需要至少两条健康线路才可跨源切换。

## 多线路连续播放和英语自动字幕

本次新增广东新闻、广东珠江、广东影视、广东少儿、广东综艺、广东经济科教、广州综合和四川卫视。「国际英语」包括 BBC News、DW English、Euronews English、NHK World Japan、TRT World、CGTN。目录只表示支持识别，是否可播放取决于实际直播源。已设置观看权限的站点请在「用户与观看权限」中明确分配新增的国际英语分组。广东新闻可用 gdnews、广东新闻频道、廣東新聞或 GuangdongNewsChannel.cn 导入。后台「频道监测」列出可用备用数。

观看时，服务器为兼容的单源和多源频道维护滚动缓存，优先选择接近 720p 的音视频合一版本。起播目标为落后实时约 24 秒，实际可用时长取决于上游窗口、码率和播放器。断流期间继续读取完整分片，并在后台尝试补齐缺失序号。没有观众继续请求时停止预取并释放缓存。

有备用源时，服务器提前拉取第二路，额外消耗上游流量。主路失败或超过 1.5 秒未响应时尝试备用，按节目时间戳或连续两个不同分片的内容摘要对齐，切换时保留仍获授权的旧分片，续用播放序号并插入 HLS 不连续标记。后台展示窗口时长、备用分片数及最近一次切换的时差。没有可靠时间标记且编码不同时只能尽力衔接。超过缓冲能力的断供或未收到的节目片段无法补造，网站将等待恢复，不会循环旧节目。

默认最多同时为 4 个频道维护窗口。每台主路最多 9 片、40 MiB，备用路最多 16 片、32 MiB，不含下载中分片和字幕任务。加密、分离音轨、非 MPEG-TS、超大分片、缺少媒体序号或资源不足时回退原代理。保持 /buffer/、/video/ 和 /sub/ 与 /live/、/stream/ 一样透传 Cookie 并禁用外部缓存。

在服务器项目目录执行以下命令可启用本地英语识别和简体中文 WebVTT 字幕。先安装 curl、unzip 和 Docker Compose v2，建议至少为字幕另留两核 CPU、2 GiB 内存及 4 GiB 磁盘。首次安装需要访问 Docker Hub、PyPI、Hugging Face 和 Argos。

```sh
./enable-captions.sh
docker compose --profile captions ps
```

重新打开英语频道，支持 HLS 字幕轨的播放器默认选择「简体中文 · 自动翻译」。在网页视频控件的字幕菜单中可关闭。自动字幕同样占用上述缓存窗口，暂不覆盖回退原代理的格式。字幕按视频分片生成，音频仅发往 Compose 内网服务，直播不会等待推理。字幕可能延迟、错译或漏句；繁忙时跳过部分字幕。设备对 HLS 字幕的支持可能不同。首次启用请先测一个频道。关闭服务时执行 `rm -f private/captions.enabled && docker compose --profile captions stop captions`。

模型为 Systran/faster-whisper-tiny.en 与 Argos translate-en_zh 1.9（原 OPUS-MT 模型 CC BY 4.0，Jörg Tiedemann、Santhosh Thottingal，2020）。下载后校验 SHA-256。未向仓库上传模型或节目内容。

## 断线恢复与动态节点

在 /admin 的「自动匹配频道」中，已授权且未过期的公网 IPv4 HTTP 端口 82 央视目录默认开启同频道节点验证（含已有配置）。仅接受入口第一次跳转至 HTTP 端口 81 的公网 IPv4，频道编号须与目录及入口路径一致。探测清单和分片通过后才将线路标为可用。节点不会自动写入永久授权列表。可取消「自动验证」并保存。该验证不能鉴别画面内容或证明版权。遇到 mkt.m3u8 或其他央视编号的跳转时拒绝跟随并尝试恢复原线路。

其他端口仍可单独在可信来源下设置「智能修复」。核对分发地址后，按来源、协议和端口各选一个可信样本并保存。此项默认关闭，全选来源不会自动开启。启用后，上游可把同一央视频道的首个请求调度到相同协议和端口的其他公网 IPv4 地址。只对 /live/cctv数字（可含 hd、md、sd）.m3u8 和对应分片子目录有效。仅对有整组转播权限的可信服务使用，明文 HTTP 可能被篡改。不匹配的跨域目标仍需单独确认。取消勾选并保存即可关闭。

检测通过的跳转地址仅在服务内存中直接复用最多 45 秒，过期后 90 秒内可在故障时重新验证，复测通过后再使用，避免频繁切换节点。当前线路短暂报错时，后台对部分错误复测一次，同优先级优先保留可用线路。探测最新分片遇到部分上游错误时会检查前一片，分片可达不保证后续节目连续。播放器发生致命错误时按 2、4、8、16、20 秒间隔尝试重连，关闭或换台可停止。多线路结果见管理后台「频道监测」。订阅地址及下载入口位于后台「晴空电视订阅」。已有订阅链接和状态接口仍可直接访问。超时区分入口、画质清单与视频分片。连接域名时可尝试多个公网 IPv4 地址。上游明确返回地区限制时，优先使用已授权的其他可用线路，受限线路约 5 分钟后复测。没有其他可用线路时需补充有效来源。

## 频道自动匹配

已初始化后台的用户执行 `git pull --ff-only && docker compose restart app` 后打开 /admin。选择「自动匹配频道」，按整组来源确认转播范围，设置一次截止时间，保存即可。界面预览按来源聚合的频道和候选数。选择全选前请核实所有来源的授权。没有覆盖全部频道的授权时，改用相应范围的可信订阅或单台配置。

系统按协议、主机和端口限定来源，匹配现有 50 个频道。每 15 分钟自动跟随所选来源的新增线路和地址变更；新域名不会自动加入。撤销时取消勾选并保存。设置持久化于 private/providers.json。没有可用信号时不会发布占位频道。

已有多台清单可直接使用「远程订阅 · 多频道」，约每 30 秒同步。支持简繁体、常见中英文别名和清晰度后缀。每份清单同频道最多保留 6 条不同线路，公开目录优先保留标称清晰度高的候选。多份订阅按地址去重，按优先级和实测耗时选线。相互冲突的标签、CCTV-5+ 和独立的 4K/8K 频道不会合并到普通频道。候选数、配置数与可用数分别统计。

## 直播源管理后台

已部署服务器升级时在项目目录运行

```sh
git pull --ff-only
sh setup-admin.sh
```

首次部署请先运行下方启动步骤。初始化脚本依赖 openssl、sha256sum 和 Docker Compose v2，只重建 app 容器，短暂中断播放。保管首次输出的密钥，使用 HTTPS 打开本站 /admin。遗失时运行 sh setup-admin.sh --reset 轮换。不要将密钥放入网址或发送给他人。请在网关限制 /admin 和 /api/manage 访问范围并绕过缓存。private/ 持久化密钥摘要及明文上游配置，禁止共享、提交或公开备份。

- 在后台添加单频道 HLS，或选择「远程订阅 · 多频道」添加 HTTPS M3U / JSON 订阅。最多 12 份后台订阅和 120 条后台记录。单份订阅中同频道可保留最多 6 条不同线路，JSON 可使用地址数组。可编辑、删除后台记录，文件导入仍由原文件管理。
- 订阅须填写所有许可的媒体来源，包含协议、域名及非默认端口，用空格分隔。单频道可留空，跨域 HLS 则补全独立 CDN 来源。例如 https://cdn.example.org http://media.example.org:8080 。仅支持公网 IPv4 上游，HTTP 明文只用于无凭据的可信信号。不要提交订阅令牌到公开仓库。
- 自动匹配遇到新的分发地址时，在后台「自动匹配频道」下方核对来源和目标，勾选可信的「允许分发地址（整组频道）」并保存。全选来源不会选中新的分发地址。后台自动复测，授权随来源一起到期。
- 公开目录候选可填入表单，确认转播权限和到期时间后保存。保存的候选为固定地址；需要跟随供应商更新时请使用订阅。检测失败的线路不会发布，仍会定时重试。监测耗时覆盖清单与最多 64 KiB 分片的读取，kbps 是短样本估计，不代表编码码率。测速和心跳会消耗流量。
- 若主源失败后台自动切换可用备用源，网页在下一次状态刷新时重新加载播放器。请在频道诊断中查看 HTTP 状态、连接超时、DNS、跨域或分片错误。配置订阅和线路的状态只表示技术可达性，不保证节目内容和播放权限。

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
频道键为 cctv1 至 cctv17、jade、pearl、rthk31、macau、info、gdsports（广东体育）。/api 只返回有效频道编号。/live/频道键.m3u8 代理标准 HLS，重写同源子清单、URI 属性和分片，支持单范围请求。上游支持 HTTP 和 HTTPS，管理后台可指定跨源 CDN，仅对媒体请求跟随同源或已批准的分发地址（最多 4 次，禁止 HTTPS 跳转到 HTTP），不转发浏览器凭据。到期拒绝新请求，已缓存数据仍可能播放。手动切换依赖 hls.js 及多档源，原生 HLS 由浏览器控制。
## 上线前
本版本用于个人试播。尚无地区和节目级鉴权、DRM、节目单及节目级运营审核。公开部署前需按授权补齐访问控制、HTTPS、限流、出口网络限制与监控。不要把受限内容通过预览对外分发。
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

升级旧版请在项目目录执行 git pull --ff-only 和 docker compose restart app。现有 HTTPS 网关及端口保持不变。配置文件只放在自己的服务器上，切勿提交带密钥的地址。管理后台「频道监测」和 /api/status 展示公开状态及按设备本地时间显示的检查记录，不含源地址。docker compose logs --tail=80 app 可查看状态变化。

### 一次性导入
使用管理员信任的 M3U 频道列表（非 HLS 分片清单）或 JSON 对象。按 tvg-id、tvg-name 和显示名称交叉匹配。未知、相互冲突、重复或无效的条目跳过。时间请改为真实授权到期时刻。示例域名仅用于说明格式。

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

首条预览，第二条合并并覆盖同名频道，旧文件备份为 sources.json.时间戳.bak。JSON 可采用上文 sources.json 格式。删除本地条目后会使用订阅中的同名频道。本地和订阅的同名线路共同参与测速，定期变化的地址请只放在订阅中。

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

## 自动导入

升级用 `git pull --ff-only && docker compose restart app`。不需要为每个频道执行导入命令。登录 /admin 后打开「频道监测」查看目录同步数、匹配频道数、候选数和本地清单数。也可查看 /api/status 的 auto 字段。频道匹配、地址符合条件、服务器探测成功是三个不同阶段。

- 启动时自动读取 IPTV-org 的 cn、hk、mo 公开 M3U 目录和 streams.json 总目录（上限 8 MiB）。总目录按频道编号匹配并去重，CCTV-4 使用亚洲版，排除其他地区版本、CCTV-4K 和 CCTV-5+。若仅有地区受限线路，页面单独提示。新来源仍须确认授权，此后每 15 分钟更新。部分目录失败时每分钟重试，缓存最多保留一小时。只解析已知频道，区分 HTTP 和 HTTPS，跳过标记地区限制、非标准后缀等条目。公开目录不代表获得转播权。未确认来源不会被服务器直接拉流。
- 在项目目录运行 `docker compose exec -T app node catalog.mjs` 查看当前候选频道编号、标称画质和路径前缀。仅将有转播授权的专用媒体域名及路径加入 auto.json，避免共享托管域名的根目录。每次更新按标称画质优先选择匹配前缀的第一条，再由监测器检查。未通过检测的线路不发布。以下为格式示例，替换为真实前缀及期限，末尾保留斜杠。

```json
{
  "until":"2027-12-31T23:59:59+08:00",
  "gdsports":{"prefixes":["https://media.example.org/gd/"],"until":"2027-12-31T23:59:59+08:00"}
}
```

- 本地自动导入将可信的 .m3u、.m3u8 频道列表或 .json 清单放入 imports/，按原批量导入格式编写。顶层 until 是本地条目缺省到期时间，JSON 条目可独立指定。单文件不超过 2 MiB，建议用原子替换方式更新。约每 3 秒扫描，删除文件会撤销对应条目。文件解析错误时暂留该文件上次有效结果直至到期、删除或服务重启。请勿把不可信文件放入此目录。
- 同名频道按自建信号、主线路（含 sources.json 和 subscription.json）、备用线路、自动导入的顺序选用。同级优先选择探测耗时较低的线路。imports/ 中的同名配置按文件名字典序以后者为准。所有配置只在服务器本地保存。目录拉取需服务器可访问 https://iptv-org.github.io ，不可用时不影响本地和独立订阅。

## 晴空电视自建数据源

网页、频道识别、监测、JSON 和 M3U 共享 directory.mjs 中的 50 个频道编号。站内已有的直播源自动纳入订阅，无需二次导入。不要将本站的订阅反馈到自身。更新时运行 git pull --ff-only 和 docker compose restart app。默认使用 .env 中的 TV_DOMAIN 生成 HTTPS 订阅内链接。如果没有域名或使用自定义端口，请将 TV_PUBLIC_URL 设置为播放器能访问的站点根地址（含协议和端口），例如 TV_PUBLIC_URL=https://tv.example.com 。若两者均未设置则输出相对路径。修改后重启 app。Cloudflare 应对 /api*、/live.m3u、/live/*、/stream/* 绕过缓存。

| 地址 | 用途 |
| --- | --- |
| /api/channels | 全部频道、分组、线路状态、检查时间与本站播放地址，未接入时 url 为 null |
| /live.m3u | 播放器订阅，只列当前有有效线路的频道。无可用频道时仅有 #EXTM3U 文件头 |
| /live/gdsports.m3u8 | 广东体育的固定播放路径。其他频道替换编号，未接入返回 404 |
| /api/status | 探测、导入和目录状态 |

### 传入自己的信号
已获准分发的编码器可直接在主机 feeds/频道编号/ 下持续写入 index.m3u8，使用同目录相对文件名和独立 TS 分片（推荐每 4 秒更新，子清单和分片文件名仅使用字母、数字、下划线或连字符）。采用临时文件加原子更名。不要把已录制片段当作实时信号。这里不开放匿名推流端口。

主机安装带 libx264 的 FFmpeg 后，可用下列命令将一路输入转为本地 HLS。源地址须替换为实际有权转播的输入。避免将含密钥的地址写入命令历史或暴露给其他系统用户。
```sh
./ingest.sh gdsports 'https://media.example.org/live/index.m3u8'
```
脚本在前台运行，一个频道只运行一个写入进程，退出即停止更新。需要常驻时请由主机进程管理器托管。编码占用 CPU、磁盘和带宽，优先考虑编码器直接写入。自建信号优先于其他配置。index.m3u8 超过 90 秒未更新后停止使用，恢复原有配置或退出可用列表。停播时请同时处理其他同名输入。feeds 不提交到 Git。接口继承网站的访问范围，公开站点的订阅也是公开的，部署受限信号前须在网关对所有相关路径做相应访问控制。
