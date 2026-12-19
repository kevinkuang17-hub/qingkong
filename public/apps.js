const byId=id=>document.getElementById(id)
if(/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)document.body.classList.add('apple')
function show(id,url,status,hint,label,external=false){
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
  qr.addData(url);qr.make()
  box.querySelector('.qr').innerHTML=qr.createSvgTag(6,24)
 }catch{}
}
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({android,androidSize,androidBuild,iosBuild,ios,ipa,project,profile})=>{
 const size=androidSize?' · '+(androidSize<1048576?Math.ceil(androidSize/1024)+' KB':(androidSize/1048576).toFixed(1)+' MB'):''
 show('android',android&&location.origin+'/apps/android.apk',android?'可安装':'未发布',android?(androidBuild?'构建 '+androidBuild+' · ':'')+'扫码下载安装包'+size+'，打开后按提示安装。':'暂未发布安卓安装包。','下载 APK')
 if(android)byId('checksum').textContent='SHA-256  '+android
 byId('apple-help').hidden=!project
 const guide=location.origin+'/apps/ios'
 show('ios',guide,ios?(iosBuild?'原生版 '+iosBuild:'原生版'):profile?'描述文件':'安装帮助',ios?'扫码打开安装指南，前往 Apple 官方渠道安装。':profile?'在 Safari 中下载签名描述文件，按系统提示添加主屏幕图标。':'扫码在 Safari 打开引导页，添加直播网页到主屏幕。','打开安装指南',true)
 if(ipa){
  byId('ipa-help').hidden=false
  byId('site').textContent=location.host
  byId('ipa-hash').textContent='SHA-256  '+ipa
 }
}).catch(()=>['android','ios'].forEach(id=>show(id,null,'加载失败','请检查网络并刷新页面。')))
