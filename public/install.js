const get=id=>document.getElementById(id)
const embedded=/MicroMessenger|Weibo|QQ\/|AliApp|DingTalk|FBAN|FBAV|Instagram|Bytedance|TikTok|CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent)
get('browser').hidden=!embedded
fetch('/api/apps',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({profile,profileSigned,ios})=>{
 if(ios){
  get('native').hidden=false
  get('store').href=ios
  get('store').textContent=ios.startsWith('https://testflight.apple.com/')?'打开 TestFlight':'打开 App Store'
 }
 get('state').textContent=''
 if(profile){
  get('profile').hidden=false
  get('site').textContent='快捷方式指向 '+profile+(profileSigned?'（已签名验证）':'（未签名，需在服务器执行域名签名）')
  get('download').textContent=profileSigned?'点击安装已签名描述文件':'点击安装描述文件'
  if(embedded){
   get('download').onclick=e=>{e.preventDefault();get('browser').scrollIntoView({behavior:'smooth',block:'center'});get('profileTip').textContent='微信内无法直接触发系统安装弹窗，请点右上角「···」选择「在 Safari 中打开」后再点此按钮。'}
  }
  if(!profileSigned)get('profileTip').textContent='此描述文件用于添加可移除的全屏桌面图标。若系统提示「未签名」，确认域名无误后点「安装」并输入锁屏密码即可。'
 }else get('state').textContent='当前站点未启用 HTTPS 域名，无法生成描述文件，请使用下方 Safari 手动添加方式。'
}).catch(()=>get('state').textContent='暂时无法获取发布信息，请刷新或使用 Safari 分享菜单。')
