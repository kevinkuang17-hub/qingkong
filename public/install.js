const get=id=>document.getElementById(id)
const embedded=/MicroMessenger|Weibo|QQ\/|AliApp|DingTalk|FBAN|FBAV|Instagram|Bytedance|TikTok|CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent)
get('browser').hidden=!embedded
get('url').textContent=location.origin+'/apps/ios'
get('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(get('url').textContent);get('copy').textContent='已复制，请切换到 Safari'}
 catch{get('copy').textContent='请长按下方地址复制'}
}
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({profile,ios})=>{
 if(ios){
  get('native').hidden=false
  get('store').href=ios
  get('store').textContent=ios.startsWith('https://testflight.apple.com/')?'打开 TestFlight':'打开 App Store'
 }
 get('state').textContent=ios?'':'原生客户端尚未签名发布。'
 if(profile===location.origin){
  get('profile').hidden=embedded
  get('site').textContent='快捷方式指向 '+profile
 }else get('state').textContent+=' 当前没有可验证的签名文件，请使用 Safari 分享菜单添加到主屏幕。'
}).catch(()=>get('state').textContent='暂时无法获取发布信息，请刷新或使用 Safari 分享菜单。')
