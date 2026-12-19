#!/bin/sh
set -eu
cd "$(dirname "$0")"
domain=${1:?请指定公网域名}
case "$domain" in *[!A-Za-z0-9.-]*|'') echo '请输入纯域名'; exit 1;; esac
command -v curl >/dev/null
app=$(docker compose ps -q app)
[ -n "$app" ] || { echo '当前 Compose 项目未运行 app，请确认部署目录和项目名称。'; exit 1; }
mount=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app"}}{{.Source}}{{end}}{{end}}' "$app")
if [ "$(pwd -P)" != "$mount" ]; then
 echo "运行中的 app 使用 $mount ，与当前目录不一致。请核对项目后在实际部署目录更新。"
 exit 1
fi
expected=$(sha256sum public/index.html | cut -d' ' -f1)
echo "已核对容器目录 $mount ，目标首页 $expected"
sh ./stamp-version.sh
docker compose restart app
docker compose exec -T app node - "$expected" <<'JS'
const {createHash}=require('node:crypto')
;(async()=>{
 for(let n=0;n<30;n++){
  try{
   const page=await fetch('http://127.0.0.1:3000/',{signal:AbortSignal.timeout(2000)})
   const api=await fetch('http://127.0.0.1:3000/api/status?compact=1',{signal:AbortSignal.timeout(2000)})
   if(page.ok&&api.ok&&createHash('sha256').update(await page.text()).digest('hex')===process.argv[2]&&api.headers.get('x-qingkong-build')===process.argv[2]){
    const {channels}=await api.json()
    console.log('容器已更新，游客开放频道',channels.filter(c=>c.state!=='locked').length)
    return
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,1000))
 }
 console.error('容器版本校验失败，请检查 docker compose logs --tail 30 app')
 process.exitCode=1
})()
JS
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
check(){
 curl -fsS --max-time 15 --retry 2 --compressed -H 'Cache-Control: no-cache' "$@" || {
  echo '公网访问失败，尚未确认域名已切换。'; exit 1;
 }
}
for suffix in '' "?build=$expected"; do
 check -o "$dir/home" "https://$domain/$suffix"
 if ! cmp -s public/index.html "$dir/home"; then
  echo "公网首页与容器不一致。请核对该域名的 Cloudflare 回源端口、反代目标和缓存规则。"
  docker compose port web 80
  exit 1
 fi
done
check -D "$dir/headers" -o /dev/null "https://$domain/api/status?compact=1"
tr -d '\r' < "$dir/headers" | grep -Eiq "^x-qingkong-build: *$expected$" || {
 echo '公网状态接口与首页版本不一致，请检查 /api/ 的反代和缓存规则。'; exit 1;
}
if [ -s private/web-version ]; then
 read -r version revision < private/web-version
 check -o "$dir/version" "https://$domain/api/version"
 grep -Fq "\"version\":\"$version\"" "$dir/version" && grep -Fq "\"revision\":\"$(printf '%.10s' "$revision")\"" "$dir/version" || {
  echo '公网版本号或提交与本次部署不符'; exit 1;
 }
 echo "公网版本 v$version"
fi
echo "公网首页和状态接口校验通过，请重新打开 https://$domain/?build=$expected"
