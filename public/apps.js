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
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({android,androidSize,ios,ipa,project})=>{
 const size=androidSize?' · '+(androidSize<1048576?Math.ceil(androidSize/1024)+' KB':(androidSize/1048576).toFixed(1)+' MB'):''
 show('android',android&&location.origin+'/apps/android.apk',android?'可安装':'未发布',android?'扫码下载安装包'+size+'，打开后按提示安装。':'暂未发布安卓安装包。','下载 APK')
 if(android)byId('checksum').textContent='SHA-256  '+android
 byId('apple-help').hidden=!project
 if(ios){
  const tf=ios.startsWith('https://testflight.apple.com/')
  const hint=tf?'安装 TestFlight 后扫码，接受邀请并安装晴空电视。':'扫码前往 App Store，点击「获取」完成安装。'
  show('ios',ios,tf?'公开测试':'正式版',hint,tf?'打开 TestFlight':'打开 App Store',true)
 }else if(ipa){
  show('ios',location.origin+'/apps/ios.ipa','需签名','扫码获取原生客户端，需在电脑上签名后安装。','下载 IPA')
  byId('ipa-help').hidden=false
  byId('site').textContent=location.host
  byId('ipa-hash').textContent='SHA-256  '+ipa
 }else if(project){
  show('ios',location.origin+'/apps/ios.zip','原生工程','iPhone 需用 Mac 签名。iPad 可在 Swift Playgrounds 中运行。','下载 iOS 工程')
 }else show('ios',null,'未发布','暂未发布签名版，请联系管理员配置 HTTPS 站点。')
}).catch(()=>['android','ios'].forEach(id=>show(id,null,'加载失败','请检查网络并刷新页面。')))
