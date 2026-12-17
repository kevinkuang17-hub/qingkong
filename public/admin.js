const el=id=>document.getElementById(id)
const names=new Map(channels.map(([id,b,n])=>[id,b+' '+n]))
names.set('subscription','远程订阅 · 多频道')
for(const [id,name] of names)el('channel').add(new Option(name,id))
let secret='',editing='',timer,loading=false
const message=text=>el('message').textContent=text
function reset(){
 editing=''
 el('edit').reset()
 el('title').textContent='添加线路或订阅'
}
function form(row){
 reset()
 editing=row.key||''
 el('title').textContent=editing?'编辑线路或订阅':'添加候选线路'
 el('channel').value=row.id
 el('url').value=row.url
 el('origins').value=(row.origins||[]).join(' ')
 el('priority').value=row.priority||1
 if(row.until){
  const date=new Date(row.until)
  el('until').value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
 }
 el('edit').scrollIntoView()
}
function card(parent,title,desc,actions={}){
 const node=document.createElement('article')
 node.textContent=title
 const details=document.createElement('small')
 details.textContent=desc
 node.append(details)
 for(const [label,fn] of Object.entries(actions)){
  const btn=document.createElement('button')
  btn.textContent=label
  btn.onclick=fn
  node.append(btn)
 }
 el(parent).append(node)
}
function render(data,status){
 el('summary').textContent=data.rows.length+' 条后台配置 · 每 5 秒刷新'
 for(const key of ['rows','candidates','diagnostics'])el(key).replaceChildren()
 if(!data.rows.length)el('rows').textContent='暂无后台配置。文件导入的线路在下方诊断中显示。'
 for(const row of data.rows){
  const info=data.report[row.key]
  const result=Date.parse(row.until)<=Date.now()?'已过期':info?.reason||info?.lines?.map(l=>l.ok?l.ms+' ms · '+l.kbps+' kbps':l.reason).join(' / ')||(info?'匹配 '+info.count+' 台':'等待检测')
  card('rows',names.get(row.id)+' · '+(row.priority===1?'主':'备')+' · '+new URL(row.url).origin,result+' · 到期 '+new Date(row.until).toLocaleString(),{
   编辑:()=>form(row),删除:()=>{if(confirm('删除该线路或订阅？'))update({remove:true,key:row.key})}
  })
 }
 el('cTitle').textContent='公开目录候选 · '+data.candidates.length+' 条'
 for(const entry of data.candidates)card('candidates',names.get(entry.id)+' · '+new URL(entry.url).origin,entry.height?entry.height+'p':'画质未知',{填入:()=>form(entry)})
 for(const c of status.channels){
  const state={empty:'未接入',online:'正常',checking:'检测中',fallback:'已切换备用',offline:'离线',expired:'到期'}[c.state]
  card('diagnostics',names.get(c.id)+' · '+state,[c.reason,c.count?c.count+' 条线路':'',c.ms?c.ms+' ms · '+c.kbps+' kbps':'',c.checked?new Date(c.checked).toLocaleTimeString():''].filter(Boolean).join(' · '))
 }
}
async function update(change){
 if(loading&&!change)return
 loading=true
 try{
  const response=await fetch('/api/manage',{headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},method:change?'POST':'GET',body:change?JSON.stringify(change):undefined})
  if(!response.ok)throw Error(({401:'管理密钥无效',503:'后台未初始化，请先运行 setup-admin.sh',409:'线路重复或已被修改'})[response.status]||'保存或读取失败，请检查地址、域名、到期时间和权限。')
  const data=await response.json()
  const status=await (await fetch('/api/status')).json()
  render(data,status)
  if(change){reset();message('已保存，后台正在检测。')}
  el('login').hidden=true
  document.querySelector('main').hidden=false
  if(!timer)timer=setInterval(()=>update(),5000)
 }catch(e){message(e.message)}
 finally{loading=false}
}
el('auth').onsubmit=e=>{
 e.preventDefault()
 if(!isSecureContext)return message('请使用 HTTPS 或 localhost 访问管理后台。')
 secret=el('token').value.trim()
 el('token').value=''
 message('')
 update()
}
el('edit').onsubmit=e=>{
 e.preventDefault()
 update({key:editing,id:el('channel').value,url:el('url').value.trim(),origins:el('origins').value.split(/[\s,，]+/).filter(Boolean),priority:Number(el('priority').value),until:new Date(el('until').value).toISOString()})
}
el('cancel').onclick=reset
el('logout').onclick=()=>location.reload()
