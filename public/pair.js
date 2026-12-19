'use strict'
const el=id=>document.getElementById(id)
const token=location.hash.slice(1)
if(token)history.replaceState(null,'',location.pathname)
const message=text=>el('state').textContent=text
async function send(data,url='/api/pair'){
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',signal:AbortSignal.timeout(9000)})
 if(!r.ok)throw Error(({401:'请检查账号和密码',409:'此登录请求已处理或已失效',410:'二维码已过期，请重新扫码',429:'操作过于频繁，请稍后再试',403:'请使用本站配置的 HTTPS 域名打开'})[r.status]||'登录失败，请稍后重试')
 return r.json()
}
function digits(code){el('code').textContent=code;el('digits').hidden=false}
async function inspect(){
 const data=await send({action:'inspect',token})
 digits(data.code)
 el('user').textContent=data.name?'当前账号 · '+data.name:'请先在手机上登录观看账号'
 el('auth').hidden=!!data.name
 el('approve').hidden=!data.name
 message('确认后该设备将保持登录。请只确认自己的设备，使用公共电视后记得退出。')
}
let active,timer
function expire(note){
 clearInterval(timer);active=null
 el('qr').replaceChildren();el('digits').hidden=true
 el('again').hidden=false;message(note)
}
async function start(){
 el('again').hidden=true
 message('正在生成二维码…')
 try{
  const data=await send({action:'start'})
  const qr=qrcode(0,'M')
  qr.addData(location.origin+'/pair#'+data.token);qr.make()
  el('qr').innerHTML=qr.createSvgTag(6,24)
  digits(data.code)
  active={token:data.token,proof:data.proof}
  const deadline=Date.now()+data.ttl*1000
  let busy=false,scanned=false
  timer=setInterval(async()=>{
   const left=Math.ceil((deadline-Date.now())/1000)
   if(left<=0)return expire('二维码已过期')
   message((scanned?'已扫码，等待手机确认 · ':'等待扫码 · ')+left+' 秒后失效')
   if(busy||left%2)return
   busy=true
   try{
    const result=await send({...active,action:'poll'})
    if(result.state==='done'){active=null;clearInterval(timer);location.replace('/')}
    if(result.state==='scanned')scanned=true
   }catch(e){expire(e.message)}
   finally{busy=false}
  },1000)
  message('等待扫码 · 120 秒后失效')
 }catch(e){expire(e.message)}
}
window.addEventListener('pagehide',()=>{
 clearInterval(timer)
 if(active)fetch('/api/pair',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({...active,action:'cancel'})}).catch(()=>{})
})
window.addEventListener('pageshow',e=>{if(e.persisted&&!token)location.reload()})
el('again').onclick=start
if(token){
 el('heading').textContent='确认设备登录'
 el('hint').textContent='请核对另一台设备上的六位设备码。确认后，该设备将使用你的观看权限。'
 el('auth').onsubmit=async e=>{
  e.preventDefault()
  try{
   await send({name:el('name').value.trim(),password:el('pass').value},'/api/session')
   el('pass').value=''
   await inspect()
  }catch(e){message(e.message)}
 }
 el('approve').onclick=async()=>{
  el('approve').disabled=true
  try{
   await send({token,action:'approve'})
   el('approve').hidden=true;el('digits').hidden=true
   el('heading').textContent='已确认登录'
   el('hint').textContent='请返回原设备继续观看。'
   message('可以关闭此页面。')
  }catch(e){message(e.message);el('approve').disabled=false}
 }
 inspect().catch(e=>message(e.message))
}else start()
