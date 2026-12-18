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
let grouped=new Map(),current='',dirty=false,gapsOnly=false
function filterGaps(){
 for(const row of el('providers').children)row.hidden=gapsOnly&&row.dataset.gap!=='yes'
 el('gaps').textContent=gapsOnly?'显示全部来源':'筛选缺台来源'
 el('all').textContent=gapsOnly?'勾选缺台来源':'全选当前来源'
}
el('gaps').onclick=()=>{gapsOnly=!gapsOnly;filterGaps()}
const selected=()=>Array.from(el('providers').querySelectorAll('input:checked'),node=>node.value)
let manual=new Set(),excluded=new Set()
const scopes=()=>Array.from(el('scopes').querySelectorAll('input:checked'),x=>x.value)
function covered(line,dirs){
 const url=new URL(line.url)
 return (!url.search||/^\?id=[a-z0-9_-]{1,40}$/i.test(url.search))&&line.directories?.some(k=>dirs.includes(k))
}
function selectOrigin(origin,checked){
 if(checked){
  excluded.delete(origin)
  if(!grouped.get(origin)?.some(x=>covered(x,scopes())))manual.add(origin)
 }else{
  manual.delete(origin)
  if(grouped.get(origin)?.some(x=>covered(x,scopes())))excluded.add(origin)
 }
}
function preview(){
 const dirs=scopes()
 let auto=0
 for(const box of el('providers').querySelectorAll('input')){
  const match=grouped.get(box.value).some(x=>covered(x,dirs))
  const added=match&&!excluded.has(box.value)&&!manual.has(box.value)
  box.checked=manual.has(box.value)||added
  if(added)auto++
  box.parentElement.querySelector('strong').textContent=added?'自动 · ':excluded.has(box.value)?'已排除 · ':''
 }
 el('managed').textContent=dirs.length?'已选 '+dirs.length+' 个目录 · 自动勾选 '+auto+' 个来源 · 已排除 '+excluded.size+' 个':'仅使用手选来源'
 const origins=selected()
 const lines=origins.flatMap(o=>grouped.get(o).filter(line=>manual.has(o)||covered(line,dirs)))
 el('coverage').textContent='已选 '+origins.length+' 个来源 · 匹配 '+new Set(lines.map(x=>x.id)).size+' 台 · '+new Set(lines.map(x=>x.id+' '+x.url)).size+' 条候选线路'
 el('expires').required=origins.length>0||dirs.length>0
}
function providers(data,status){
 const rule=data.providers
 const playable=status.channels.filter(c=>['online','fallback','unstable'].includes(c.state)).length
 const checking=status.channels.filter(c=>c.state==='checking').length
 el('saved').textContent='已保存 · 手选 '+rule.origins.length+' 个来源 · 自动接入范围 '+data.automaticOrigins.length+' 个来源 · 匹配 '+(status.auto?.autoMatched||0)+' 台 · 全站可播 '+playable+' 台 · 检测中 '+checking+' 台 · 同频道分发 '+(rule.channelEdges&&rule.directories?.length?'已开启':'未开启')+(status.auto?.checked?' · 最近同步 '+new Date(status.auto.checked).toLocaleTimeString():'')+(rule.until&&Date.parse(rule.until)<=Date.now()?' · 已到期':'')
 const needed=(data.report.directory?.lines||[]).filter(x=>x.needed).map(x=>[x.provider,x.needed])
 const missing=new Set(status.channels.filter(c=>!c.healthy).map(c=>c.id))
 const stamp=JSON.stringify([rule,data.candidates,needed,[...missing]])
 if(dirty||stamp===current)return
 el('channelEdges').checked=rule.channelEdges===true
 el('autoEdges').checked=rule.autoEdges!==false
 current=stamp
 manual=new Set(rule.origins)
 excluded=new Set(rule.excluded||[])
 el('scopes').replaceChildren()
 for(const [key,name] of Object.entries(data.directoryNames)){
  const label=document.createElement('label'),box=document.createElement('input')
  box.type='checkbox';box.value=key;box.checked=!!rule.directories?.includes(key)
  label.append(box,name)
  el('scopes').append(label)
 }
 grouped=new Map([...manual,...excluded].map(v=>[v,[]]))
 for(const entry of data.candidates){
  const origin=new URL(entry.url).origin
  if(!grouped.has(origin))grouped.set(origin,[])
  grouped.get(origin).push(entry)
 }
 el('cdnChoices').replaceChildren()
 el('providers').replaceChildren()
 if(!grouped.size)el('providers').textContent='暂无候选来源，可在下方添加一份多频道订阅。'
 for(const [origin,lines] of grouped){
  const label=document.createElement('label'),box=document.createElement('input'),hint=document.createElement('small')
  box.type='checkbox';box.value=origin;box.checked=rule.origins.includes(origin)
  hint.textContent=[...new Set(lines.map(line=>names.get(line.id)))].join('、')||'当前未发现匹配频道'
  const gaps=[...new Set(lines.filter(line=>missing.has(line.id)).map(line=>names.get(line.id)))]
  if(gaps.length){
   label.dataset.gap='yes'
   hint.textContent='可补候选 '+gaps.join('、')+' · 全部 '+hint.textContent
  }
  label.append(box,document.createElement('strong'),origin,hint)
  el('providers').append(label)
  const saved=rule.cdns?.[origin]||[]
  for(const target of new Set([...saved,...needed.filter(([o])=>o===origin).map(([,t])=>t)])){
   const option=document.createElement('label'),input=document.createElement('input')
   input.type='checkbox';input.dataset.provider=origin;input.value=target;input.checked=saved.includes(target)
   option.style.overflowWrap='anywhere'
   option.append(input,'允许分发地址（整组频道） '+origin+' → '+target)
   el('cdnChoices').append(option)
   if(/^\d+\.\d+\.\d+\.\d+$/.test(new URL(target).hostname)&&lines.some(l=>/^\/live\/cctv\d+(?:hd|md|sd)?\.m3u8$/i.test(new URL(l.url).pathname))){
    const auto=document.createElement('label'),toggle=document.createElement('input')
    toggle.type='checkbox';toggle.dataset.rotate=origin;toggle.value=target
    toggle.checked=!!rule.rotation?.[origin]?.includes(target)
    toggle.onchange=()=>{if(toggle.checked)input.checked=true}
    input.onchange=()=>{if(!input.checked)toggle.checked=false}
    auto.append(toggle,'智能修复 · 允许此来源自动切换同协议、同端口的央视公网节点')
    el('cdnChoices').append(auto)
   }
  }
 }
 filterGaps()
 if(rule.until){
  const d=new Date(rule.until)
  el('expires').value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
 }
 preview()
}
el('batch').oninput=e=>{
 dirty=true
 if(el('providers').contains(e.target))selectOrigin(e.target.value,e.target.checked)
 preview()
}
el('offScopes').onclick=()=>{
 dirty=true
 el('channelEdges').checked=false
 for(const box of el('scopes').querySelectorAll('input'))box.checked=false
 preview()
}
for(const id of ['all','none'])el(id).onclick=()=>{
 dirty=true
 for(const b of el('providers').querySelectorAll('input'))if(!b.parentElement.hidden)selectOrigin(b.value,id==='all')
 preview()
}
el('batch').onsubmit=e=>{
 e.preventDefault()
 const origins=[...manual],directories=scopes()
 if((origins.length||directories.length)&&!confirm(directories.length?'确认具备所选目录中现有及后续新增来源、手选来源的转播权限？服务器将自动接入，直到授权到期。':'确认已获所选来源的转播权限，并自动接入这些来源后续匹配的频道？'))return
 const cdns={},rotation={}
 for(const box of el('cdnChoices').querySelectorAll('input[data-provider]:checked'))(cdns[box.dataset.provider]??=[]).push(box.value)
 for(const box of el('cdnChoices').querySelectorAll('input[data-rotate]:checked'))(rotation[box.dataset.rotate]??=[]).push(box.value)
 if(Object.keys(rotation).length&&!confirm('动态节点允许上游选择新的公网 IP，仅限可信来源的同频道路径和已选协议、端口。确认开启？'))return
 update({action:'providers',origins,directories,excluded:[...excluded],cdns,rotation,channelEdges:el('channelEdges').checked,autoEdges:el('autoEdges').checked,until:origins.length||directories.length?new Date(el('expires').value).toISOString():null})
}
el('address').value=location.origin+'/live.m3u'
el('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(el('address').value);el('copy').textContent='已复制'}
 catch{el('address').select();el('copy').textContent='请手动复制'}
}
function showHealth(data){
 const a=data.auto
 if(a)el("auto").textContent=(a.checked?"公开目录 "+a.directories+"/"+(a.total||3)+" · 匹配 "+a.matched+" 台 · HTTP 候选 "+(a.http||0)+" 台 · HTTPS 候选 "+a.eligible+" 台 · 已批准 "+a.approved+" 台":"正在同步公开目录")+" · 本地清单 "+a.files+" 份"+(a.errors?" · 配置异常 "+a.errors+" 项":"")
 const time=t=>t?new Date(t).toLocaleTimeString('zh-CN'):''
 el('sync').textContent=(data.localError?'本地配置异常 · ':'')+({off:'未开启远程订阅',ok:'订阅同步成功',error:'订阅同步失败'}[data.sync]||'')+(data.syncedAt?' · 上次成功 '+time(data.syncedAt):'')+' · 检测清单更新、分片格式与重复内容，未核验画面台标'
 const configured=data.channels.filter(x=>x.count>0).length
 const live=data.channels.filter(x=>['online','unstable','fallback'].includes(x.state)).length
 el('totals').textContent='目录共 '+data.channels.length+' 台 · 已配置 '+configured+' 台 · 可播放 '+live+' 台。'+(live?'':'当前播放列表为空。')
}
function render(data,status){
 showHealth(status)
 providers(data,status)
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
  const state={empty:'未接入',online:'正常',unstable:'连接不稳',checking:'检测中',fallback:'已切换备用',offline:'离线',expired:'到期'}[c.state]
  card('diagnostics',names.get(c.id)+' · '+state,[c.lines?.join(' / ')||c.reason,c.format,c.duplicates?'合并重复线路 '+c.duplicates+' 条':'',c.mediaHosts?'分片主机 '+c.mediaHosts+' 个':'',c.reserve?.costPercent!=null?'分片下载耗时占片长 '+c.reserve.costPercent+'%'+(c.reserve.stressed?' · 持续偏慢':''):'',c.reserve?.levels?.length?'画质 '+c.reserve.levels.map(h=>h+'p').join(' / '):'',c.reserve?'缓存 '+c.reserve.seconds+' 秒 · 预取备用 '+c.reserve.standby+' 片':'',c.reserve?.pendingSeconds?'待播储备 '+c.reserve.pendingSeconds+' 秒':'',c.reserve?.edgeRecoveredAt?'节点恢复 '+new Date(c.reserve.edgeRecoveredAt).toLocaleTimeString():'',c.reserve?.switchedAt?'上次切换 '+new Date(c.reserve.switchedAt).toLocaleTimeString()+(c.reserve.gapMs==null?' · 时间差未知':' · 时间差 '+c.reserve.gapMs+' ms'):'',c.count?c.count+' 条线路':'',c.queued?'另有 '+c.queued+' 条候选轮换检测':'',c.healthy>1?'可用备用 '+(c.healthy-1)+' 条'+(c.mediaHosts===1?'（共用分片主机）':''):c.healthy===1?(c.recentEdge?'单源 · 已保留其他分发节点':'单源 · 持续查找备用'):'',c.ms?c.ms+' ms · '+c.kbps+' kbps':'',c.checked?new Date(c.checked).toLocaleTimeString():''].filter(Boolean).join(' · '))
 }
}
async function update(change){
 if(loading&&!change)return
 loading=true
 try{
  const response=await fetch('/api/manage',{headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},method:change?'POST':'GET',body:change?JSON.stringify(change):undefined})
  if(!response.ok)throw Error(({401:'管理密钥无效',503:'后台未初始化，请先运行 setup-admin.sh',409:'线路重复或已被修改'})[response.status]||'保存或读取失败，请检查地址、域名、到期时间和权限。')
  const data=await response.json()
  const status=data.status
  drawAccounts(data.audience)
  if(change?.action==="providers"){dirty=false;current=""}
  render(data,status)
  if(change){if(!change.action)reset();message('已保存，后台正在检测。')}
  el('login').hidden=true
  document.querySelector('main').hidden=false
  if(!timer)timer=setInterval(()=>update(),5000)
  return true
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

let lastAudience='',editingDisabled=false
function options(id,access){
 el(id).replaceChildren()
 groups.slice(0,-2).forEach((g,i)=>{
  const l=document.createElement('label'),b=document.createElement('input')
  b.type='checkbox';b.value=i;b.checked=access.includes(i)
  l.append(b,g+'　');el(id).append(l)
 })
}
const selectedGroups=id=>Array.from(el(id).querySelectorAll(':checked'),x=>Number(x.value))
function drawAccounts(data){
 const stamp=JSON.stringify(data)
 if(stamp===lastAudience)return
 lastAudience=stamp
 options('guests',data.public)
 el('people').replaceChildren()
 for(const u of data.users)card('people',u.name+(u.disabled?' · 已停用':''),u.access.map(i=>groups[i]).join('、')||'仅公开频道',{
  编辑:()=>{editingDisabled=u.disabled;el('uname').value=u.name;el('uname').readOnly=true;options('rights',u.access);el('pwd').value=''},
  [u.disabled?'启用':'停用']:()=>update({...u,action:'account',disabled:!u.disabled}),
  删除:()=>confirm('删除 '+u.name+' 的观看账号？')&&update({...u,action:'account',remove:true})
 })
}
el('savePublic').onclick=()=>confirm('修改公开频道？取消公开的分组需要登录并获得授权才能播放。')&&update({action:'public',access:selectedGroups('guests')})
function clearAccount(){editingDisabled=false;el('person').reset();el('uname').readOnly=false;options('rights',[])}
clearAccount()
el('newPerson').onclick=clearAccount
el('person').onsubmit=async e=>{
 e.preventDefault()
 if(!el('uname').readOnly&&JSON.parse(lastAudience).users.some(u=>u.name===el('uname').value)){
  message('账号已存在，请点击该账号的编辑按钮。')
  return
 }
 const ok=await update({action:'account',name:el('uname').value,password:el('pwd').value,access:selectedGroups('rights'),disabled:editingDisabled})
 if(ok)clearAccount()
}
