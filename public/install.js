const get=id=>document.getElementById(id)
const embedded=/MicroMessenger|Weibo|QQ\/|AliApp|DingTalk|FBAN|FBAV|Instagram|Bytedance|TikTok|CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent)
get('browser').hidden=!embedded
get('url').textContent=location.origin+'/apps/ios'
get('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(get('url').textContent);get('copy').textContent='已复制，请切换到 Safari'}
 catch{get('copy').textContent='请长按下方地址复制'}
}
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({profile,profileSigned,ios})=>{
 if(ios){
  get('native').hidden=false
  get('store').href=ios
  get('store').textContent=ios.startsWith('https://testflight.apple.com/')?'打开 TestFlight':'打开 App Store'
 }
 get('state').textContent=''
 if(profile){
  get('profile').hidden=embedded
  get('site').textContent='快捷方式指向 '+profile+(profileSigned?'（已签名）':'（标准桌面快捷方式）')
  get('download').textContent=profileSigned?'下载已签名描述文件':'下载描述文件（添加到主屏幕）'
  if(!profileSigned)get('profileTip').textContent='此描述文件仅用于添加可移除的全屏网页图标。安装时系统可能提示「未验证」，属未签名快捷方式正常提示，确认域名无误后点「安装」并输入锁屏密码即可。'
 }else get('state').textContent='当前站点未启用 HTTPS 域名，无法生成描述文件，请使用下方 Safari 手动添加方式。'
}).catch(()=>get('state').textContent='暂时无法获取发布信息，请刷新或使用 Safari 分享菜单。')
