#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
root=$(pwd -P)
host=${1:?用法: sudo bash setup-domain-profile.sh 域名 [证书目录]}
dir=${2:-}
[[ -z $dir ]] || dir=$(realpath "$dir")
[[ "$root" =~ ^/[A-Za-z0-9_./-]+$ && "$dir" =~ ^[A-Za-z0-9_./-]*$ ]] || exit 1
[[ $EUID = 0 ]] || { echo '请使用 sudo 执行，签名和定时任务在宿主机运行。'; exit 1; }
systemctl --version >/dev/null
/usr/bin/python3 -I domain-profile.py "$host" ${dir:+"$dir"}
install -d -m 700 /etc/qingkong
install -m 600 domain-profile.py webclip.plist /etc/qingkong/
cat >/etc/systemd/system/qingkong-profile.service <<EOF
[Unit]
Description=Renew Qingkong Web Clip domain signature
After=docker.service
[Service]
Type=oneshot
WorkingDirectory=$root
ExecStart=/usr/bin/python3 -I /etc/qingkong/domain-profile.py $host $dir
PrivateTmp=true
NoNewPrivileges=true
UMask=0077
EOF
cat >/etc/systemd/system/qingkong-profile.timer <<'EOF'
[Unit]
Description=Re-sign Qingkong Web Clip after TLS renewals
[Timer]
OnCalendar=*-*-* 03,15:10:00
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now qingkong-profile.timer
echo "安装引导 https://$host/apps/ios"
