# 晴空电视原生客户端与观看权限

## 部署服务

在运行中的服务器执行以下命令。部署沿用原 Docker Compose 配置、域名、HTTPS 和反向代理，不新增端口。重启会清除在线会话，账号和分组配置保留。

```sh
cd /opt/qingkong
git pull --ff-only origin main
sh update-all.sh
```

Android 构建使用 x86_64 Linux、Docker、curl 和能够下载 Google Android SDK 的网络。脚本读取 .env 内的 TV_DOMAIN，也可以执行 `TV_DOMAIN=你的域名 ./build-android.sh`，域名不带 https://。先阅读并接受适用的 Android SDK 许可。下载的 SDK 压缩包保存在项目同级的 qingkong-android-sdk，构建前验证 SHA-256。构建失败时已部署的服务和原 APK 保持可用。

打开网站的 /apps。安卓扫码直达已签名 APK，用户核对哈希、允许浏览器安装本次下载的应用并确认安装。首次发布后务必离线备份项目同级的 qingkong-android-keys 整个目录，包括密钥和密码。不要将它们放入仓库或网站公开目录。丢失密钥后无法在原安装上覆盖升级。升级时递增 mobile/android/AndroidManifest.xml 的 versionCode 和 versionName，重跑脚本，使用原签名目录。安装包保存在 private/mobile/android.apk。构建服务器不应向非管理员开放写入。

Android 8.0 起，原生 Java 界面，VideoView 播放 HLS。iOS 16 起，SwiftUI、AVPlayer 和系统播放控件。两端均支持搜索、登录、刷新、直播错误重连。前台每 5 秒从同一站点同步可播放频道和观看权限。断线等待重连时，发现已恢复或线路版本变化会提前重连，正常播放不强制切换。应用只连接构建时设置的 HTTPS 站点。没有内置第三方直播地址或管理密钥。

从 1.3 起，安卓根据服务器 APK 的实际构建号与哈希提示升级。iOS 仅在配置了有效的 TestFlight 或 App Store 链接，且管理员把已发布的数字构建号写入 private/mobile/ios.build 后显示更新入口。旧版本用户需首次手动安装 1.3。两端都需要用户确认安装。

## 账号与观看范围

登录 /admin，打开「用户与观看权限」。管理员仍用服务器管理密钥。普通观看账号不能管理来源，也不能新增用户。

1. 新建小写用户名，设至少 10 位密码，勾选额外分组并保存。
2. 无权限配置时默认公开 CCTV-1、CCTV-4、CCTV-13、CCTV-14、广东卫视和广州综合。已有配置继续生效，后台可载入推荐的 6 台并保存。演示片始终公开。
3. 权限为公开频道和账号授权的并集，支持按组、单台和组内排除。仅调整频道权限保留登录，修改密码、停用或删除账号会撤销登录。已缓存片段可播放至缓存结束。原生客户端用密码登录，网页版另支持手机扫码确认登录。
4. 用户名、scrypt 密码摘要和授权保存在 private/audience.json，备份时保护该文件。会话为 HTTPS 安全 Cookie，有效期 180 天，访问频道列表时每天最多自动续期一次。服务重启保留会话。安卓 1.4 起通过 Android Keystore 加密存储设备 Cookie，iOS 使用系统 Cookie 存储。首次升级需重新登录。只有登录观看账号后才有相应私有直播权限，管理密钥不作为播放器凭据。
5. /api/channels、/live.m3u、/live/频道.m3u8 与 /stream/ 分片均按访问者权限检查。无 Cookie 的外部播放器只收到公开频道。Cloudflare 和其他代理切勿缓存这些路径或 /api/*。后台中的订阅链接不含私人凭证。

## iOS 签名和扫码发布

没有 Apple Developer 资格时不能向公众发布原生安装包，mobileconfig 不能代替签名。此目录提供原生源码及 XcodeGen 工程定义，未提供伪装成应用的网页快捷方式。

### 由 Xcode 自动签名

在 Mac 安装 Xcode 16 或更新版本，在 Xcode → Settings → Accounts 登录 Apple 账号并完成授权，执行 `brew install xcodegen`。在仓库根目录执行下面的命令。示例中的 TEAM_ID 和 DEVICE_ID 需要换成自己的团队标识和设备 UDID。请勿向聊天、网站或公开仓库提交密码、验证码、证书私钥或签名包。

个人自用可在 Xcode 中选择免费的 Personal Team。连接并信任 iPhone，开启开发者模式，通过 Xcode → Window → Devices and Simulators 查看 Identifier。个人团队的签名有效期通常为 7 天，到期需重新签名安装。若不知道团队标识，先在 mobile/ios 内执行 `xcodegen generate && open Qingkong.xcodeproj`，在 Signing & Capabilities 选择团队，查看 Build Settings 里的 Development Team 值。

```sh
export TV_DOMAIN=tv.example.com
export TEAM_ID=ABC1234567
export DEVICE_ID=00000000-0000000000000000
bash mobile/ios/sign.sh device
```

脚本使用系统登录的开发者身份，允许 Xcode 自动登记指定设备并管理证书及配置文件，核验签名、团队、应用标识及站点后安装到该设备。默认使用团队专属应用标识，覆盖已有安装时应额外设置原 BUNDLE_ID。每次运行都会重新生成 Xcode 工程，定制项请通过环境变量传入。

向用户发布须加入 Apple Developer Program，在 App Store Connect 登记应用，使用有分发权限的团队和对应的应用标识。沿用上面设置的域名和团队，指定未使用过的构建号。

```sh
BUNDLE_ID=com.example.tv BUILD_NUMBER=5 bash mobile/ios/sign.sh store
```

脚本只在 Mac 本地导出并验证 App Store Connect IPA，打印文件路径。请用 Transporter 上传，完成 TestFlight 或 App Store 发布后，按下方步骤填写真实链接。分发包不能直接通过 Safari 安装。未签名通用包不会被替换。Apple 开发者授权和签名资格不能用 HTTPS 证书代替。

### 通过 Xcode Organizer 手动发布

在装有 Xcode 的 Mac 上登录开发者账号，安装 XcodeGen，填入实际域名、Team ID 和唯一的 App ID。首次上传前在 App Store Connect 建立对应的应用记录。脚本生成 Xcode 工程并以自动签名归档。

```sh
brew install xcodegen
cd mobile/ios
TV_DOMAIN=tv.example.com TEAM_ID=YOUR_TEAM BUNDLE_ID=com.example.tv BUILD_NUMBER=1 ./archive.sh
```

在 Xcode Organizer 选择 Distribute App 和 App Store Connect，上传并按苹果流程配置 TestFlight 外部测试组、测试说明和所需审核。每次上传递增 BUILD_NUMBER。取得真实公开邀请链接后，在服务器项目目录执行以下命令，将示例替换成自己的邀请链接。

```sh
printf '%s\n' 'https://testflight.apple.com/join/实际邀请码' > private/testflight.txt
```

/apps 的苹果二维码固定打开本站 /apps/ios 安装指南。配置有效的 TestFlight 或 App Store 链接后，引导页显示官方原生安装入口。未配置时不会引导用户直接下载未签名 IPA。测试版本有有效期，到期前需要更新版本。分发前请确认频道、地区和平台的内容分发许可。

## iPhone 主屏幕入口

使用系统相机重新扫描 /apps 的二维码，点击系统提示打开引导页。微信等内置浏览器请通过菜单选择 Safari 或复制地址。网页不能强制启动 Safari 或替用户批准安装。

没有合适的证书时，安装页只提供 Safari 分享菜单的「添加到主屏幕」。主屏幕入口打开直播网页，原生客户端另需 Apple 签名。旧二维码若仍指向 IPA，请用 /apps 页上的二维码替换。

### 使用本站域名证书签名

域名签名仅用于可移除的全屏 Web Clip。域名证书由可信机构签发且允许数字签名时，脚本能生成 CMS 签名。请确认签发机构允许这个用途。OpenSSL 校验的是 TLS 证书链、主机名和签名完整性，不能保证 iOS 信任该证书签署的描述文件。如果系统提示「未验证」，请取消安装，改用 Safari 手动添加。不要安装自签根证书。

在使用 systemd 的 Linux 服务器上运行，需要 Python 3.8 以上并支持 memfd_create、OpenSSL 3 和系统 CA 证书。下例中的域名须与 .env 一致，仓库目录仅管理员可写。若使用 Traefik，还需本机 Docker Compose 和原有的 edge 服务。

```sh
cd /opt/qingkong
git pull --ff-only origin main
docker compose restart app
sudo bash setup-domain-profile.sh tv.example.com
```

默认先读取 /etc/letsencrypt/live/对应域名/，否则从本项目 Traefik 的 le 证书存储中查找该域名。如果证书在其他位置，可将含 fullchain.pem 和 privkey.pem 的目录作为第二个参数。私钥保持在宿主机，不能将证书目录放在项目内或挂载到播放容器。Cloudflare 托管的边缘证书无法代替本机证书和私钥。

首次签名成功后，脚本将签名程序和模板复制到 /etc/qingkong，每天按服务器本地时间 03:10、15:10 重新读取证书并签名。原 Certbot 或 Traefik 继续负责证书续期。重签只更新服务器提供的下载文件。更换站点、签名脚本或模板后请重新运行安装命令。重签失败保留上一次的文件，校验过期或不匹配时停止提供下载。

```sh
systemctl list-timers qingkong-profile.timer
sudo systemctl start qingkong-profile.service
sudo journalctl -u qingkong-profile.service -n 15 --no-pager
```

通过 /apps/ios 使用 Safari 下载，打开设置中的「已下载描述文件」，只在系统确认签名有效且内容仅包含本站网页快捷方式时安装。停止域名自动签名可执行 `sudo systemctl disable --now qingkong-profile.timer`。如需下架，把 private/mobile/profile.json 移至仓库外保管。

### 使用独立的 CMS 证书签名

先停用域名签名定时器，准备允许 CMS 文档签名且目标设备信任的证书、配套私钥及中间证书链。脚本使用 OpenSSL 的 S/MIME 签名用途检查，拒绝只允许服务器 TLS 的证书。不要导出 Traefik 的私钥或向用户发送自签根证书。签名材料保留在宿主机仓库外，脚本只将签名结果写入 private/mobile/profile.json。

```sh
cd /opt/qingkong
./sign-profile.sh /etc/qingkong/sign/leaf.pem /etc/qingkong/sign/key.pem /etc/qingkong/sign/chain.pem
```

宿主机需要 Bash、OpenSSL、Python 3 及 Node 22+ 或已运行的 app 容器。证书更新、站点或图标变更后重新签名。签名过期或内容不匹配时停止分发。下载后仍需在设备检查签发者及验证状态。

## 手机播放与更新

```sh
cd /opt/qingkong
git pull --ff-only origin main
./enable-hd.sh
sh update-all.sh
```

使用与旧 APK 相同的签名目录。安卓用户安装新版后生效。原生和 Safari 优先请求 /mobile/频道编号.m3u8，读取已缓冲的媒体清单，解码或连接失败时可改用 /safe/频道编号.m3u8。兼容模式需要 hd 服务，使用 H.264 和 AAC（有音轨时），最高 360p。直接播放的分片保留原画，网页和原生手动画质选择仍可用。未开转码时备用入口沿用原直播线路。

## 直播可靠性

常规公开目录同步为 15 分钟。目录线路全部失败时提前安排同步，距离上次至少两分钟。失效后复查备用源，优先保留同等级健康线路，高优先级主源需连续两次检测通过才从可用备用线路回切。遇到播放器代理请求故障时触发强制复测。有媒体序号的直播清单若连续 75–300 秒序号和尾片路径都不变，会标记停止更新。新节点失败时仅在原地址短期有效且策略仍允许时复测原节点。备用线路不足时仍需补充独立来源。

进入 /admin 的「自动匹配频道」，核对新增来源与分发地址，只批准拥有转播权限的可信来源。动态公网节点由管理员按协议、端口和央视路径选择开启。地区限制、权限不足和供应商停播不能通过重试解决。

扫码页使用 qrcode-generator 1.4.4，© 2009 Kazuhiko Arase，MIT 许可。二维码在浏览器本地生成。

### 个人真机和 iPad 体验

已配置 HTTPS 域名的服务器会自动生成 /apps/ios.zip。解压后得到 Qingkong.swiftpm，其中只有 Swift 源码、工程定义及图标，使用本站公开地址，不包含观看账号和私密配置。

- iPad 在“文件”中解压后用 Swift Playgrounds 打开工程，点击运行。
- iPhone 连接到装有 Xcode 的 Mac，打开工程，在签名设置选择自己的 Apple 账号与 Personal Team，改成唯一 Bundle ID，选中真机并运行。按提示开启开发者模式。个人签名一般 7 天后需重新部署。
- 如需自行签名的 IPA，在安装 Xcode 和 XcodeGen 的 Mac 上执行 `bash mobile/ios/unsigned.sh`。产物位于 mobile/ios/build/Qingkong-unsigned.ipa，需要另外签名。没有指定 TV_DOMAIN 时首次启动输入本站域名。
- 获得正式发布链接后，可把 TestFlight 公开邀请或 App Store 产品链接写入 private/testflight.txt，刷新下载页即生效。未签名版无法在 iPhone 扫码直接安装。

### 获取预编译的个人签名包

仓库中的 mobile/distribution/Qingkong-unsigned.ipa 由 GitHub Actions 的 macOS 构建任务 50430938266 编译，版本 1.3。该通用包不包含站点域名或 Apple 签名。开发者在 /apps 的安装帮助中选择下载 IPA，在电脑上用自己的签名安装后输入站点域名。iOS 16 及以上可用，未经 Apple 签名不能直接扫码安装。若需更换站点，退出观看账号后使用「站点」按钮。

每次更新 mobile/ios 时会生成新的临时 Actions 构建产物。需要核对产物后再替换仓库中提供下载的版本。不要提交个人签名包、账号信息、描述文件或签名证书。
