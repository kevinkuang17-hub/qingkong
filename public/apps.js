const byId=id=>document.getElementById(id)
const embedded=/MicroMessenger|Weibo|QQ\/|AliApp|DingTalk|FBAN|FBAV|Instagram|Bytedance|TikTok/i.test(navigator.userAgent)
if(/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)document.body.classList.add('apple')
if(embedded){
 byId('inapp').hidden=false
 byId('copyPage').onclick=async()=>{
  try{await navigator.clipboard.writeText(location.origin+'/apps');byId('copyPage').textContent='已复制，请粘贴到系统浏览器打开'}
  catch{byId('copyPage').textContent='请点击右上角「···」在浏览器打开'}
 }
}
function show(id,url,status,hint,label,external=false,qrUrl=url){
 const box=byId(id),badge=box.querySelector('span')
 badge.textContent=status
 box.querySelector('p').textContent=hint
 if(!url)return
 badge.classList.toggle('on',!url.endsWith('ios.zip')&&!url.endsWith('ios.ipa'))
 const link=box.querySelector('a')
 link.href=url;link.textContent=label;link.hidden=false
 link.classList.toggle('external',external)
 try{
  const qr=qrcode(0,'M')
  qr.addData(qrUrl);qr.make()
  box.querySelector('.qr').innerHTML=qr.createSvgTag(6,24)
 }catch{}
}
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({android,androidSize,androidBuild,iosBuild,ios,ipa,project,profile,profileSigned})=>{
 const size=androidSize?' · '+(androidSize<1048576?Math.ceil(androidSize/1024)+' KB':(androidSize/1048576).toFixed(1)+' MB'):''
 const apkUrl=android&&location.origin+'/apps/android.apk'
 const androidQr=android&&location.origin+'/apps?download=android'
 show('android',apkUrl,android?'可安装':'未发布',android?(androidBuild?'构建 '+androidBuild+' · ':'')+'扫码下载安装包'+size+'，打开后按提示安装。':'暂未发布安卓安装包，请在服务器运行 ./build-android.sh 构建。','下载 APK',false,androidQr)
 if(android)byId('checksum').textContent='SHA-256  '+android
 if(android&&!embedded&&new URLSearchParams(location.search).get('download')==='android'){
  location.href=apkUrl
 }
 byId('apple-help').hidden=!project
 const guide=location.origin+'/apps/ios'
 show('ios',guide,ios?(iosBuild?'原生版 '+iosBuild:'原生版'):profile?(profileSigned?'已签名描述文件':'描述文件'):'安装帮助',ios?'扫码打开安装指南，前往 Apple 官方渠道安装。':profile?'用 iPhone 相机扫码，在 Safari 中下载描述文件并添加主屏幕图标。':'扫码在 Safari 打开引导页，添加直播网页到主屏幕。','打开安装指南',true)
 if(ipa){
  byId('ipa-help').hidden=false
  byId('site').textContent=location.host
  byId('ipa-hash').textContent='SHA-256  '+ipa
 }
}).catch(()=>['android','ios'].forEach(id=>show(id,null,'加载失败','请检查网络并刷新页面。')))
