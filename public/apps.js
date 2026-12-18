function show(id,url,hint,label,checksum){
 const box=document.getElementById(id)
 box.querySelector('p').textContent=hint
 if(!url)return
 const qr=qrcode(0,'M')
 qr.addData(url);qr.make()
 const code=document.createElement('div')
 code.innerHTML=qr.createSvgTag(6,24)
 const link=document.createElement('a')
 link.href=url;link.textContent=label
 box.append(code,link)
 if(checksum){const note=document.createElement('small');note.textContent='SHA-256 '+checksum;box.append(note)}
}
fetch('/api/apps').then(r=>r.json()).then(({android,ios})=>{
 show('android',android&&location.origin+'/apps/android.apk',android?'Android 8.0 及以上 · 下载后确认安装':'安装包尚未发布','下载 APK',android)
 show('ios',ios,ios?'请先安装 TestFlight，再接受邀请。':'等待 Apple 签名和 TestFlight 发布。','打开 TestFlight')
}).catch(()=>document.querySelectorAll('section p').forEach(p=>p.textContent='检查失败，请刷新重试'))
