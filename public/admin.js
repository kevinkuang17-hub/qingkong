const el=id=>document.getElementById(id)
const names=new Map(channels.map(([id,b,n])=>[id,b+' '+n]))
names.set('subscription','远程订阅 · 多频道')
for(const [id,name] of names)el('channel').add(new Option(name,id))
let secret='',editing='',timer,loading=false
let hideMessage
function message(text){
 clearTimeout(hideMessage)
 el('message').textContent=text
 if(text)hideMessage=setTimeout(()=>el('message').textContent='',5500)
}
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
 navigate('lines')
 el('edit').scrollIntoView({block:'center'})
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
 return node
}
let grouped=new Map(),current='',dirty=false,gapsOnly=false,lastData
const tabs=[...document.querySelectorAll('nav button')]
function navigate(id){
 el('batch').hidden=!['sources','edges','rules'].includes(id)
 for(const t of tabs){
  const on=t.dataset.tab===id
  el(t.dataset.tab).hidden=!on
  if(on){t.setAttribute('aria-current','page');el('heading').textContent=t.textContent}
  else t.removeAttribute('aria-current')
 }
 window.scrollTo(0,0)
}
for(const tab of tabs)tab.onclick=()=>navigate(tab.dataset.tab)
navigate('sources')
const node=(tag,text='',cls='')=>{
 const n=document.createElement(tag)
 n.textContent=text;n.className=cls
 return n
}
function changeRules(){
 dirty=true
 preview()
}
const clean=s=>s.toLowerCase().replace(/[\s-]+/g,'')
function filterGaps(){
 const query=clean(el('sourceQuery').value),mode=el('sourceFilter').value
 let count=0,checked=0
 for(const row of el('providers').children){
  const on=row.querySelector('input').checked
  const matches=!mode||({on,off:!on,auto:row.dataset.kind==='auto',skip:row.dataset.kind==='skip',matched:row.dataset.empty==='no',empty:row.dataset.empty==='yes'})[mode]
  row.hidden=!matches||gapsOnly&&row.dataset.gap!=='yes'||!row.dataset.search.includes(query)
  if(!row.hidden){count++;if(on)checked++}
 }
 el('sourceCount').textContent=count+' 项 · 已选 '+checked
 el('sourceNum').textContent=grouped.size
 el('sourceEmpty').hidden=!!count
 el('all').disabled=count===checked
 el('none').disabled=!checked
 el('gaps').setAttribute('aria-pressed',String(gapsOnly))
}
el('gaps').onclick=()=>{gapsOnly=!gapsOnly;filterGaps()}
el('sourceQuery').oninput=el('sourceFilter').onchange=filterGaps
const edgeGroups=()=>[...el('cdnChoices').children]
const edgeBoxes=group=>[...group.querySelectorAll('[data-provider]')]
function filterEdges(open=false){
 const enabled=new Set(selected())
 const query=clean(el('edgeQuery').value),mode=el('edgeFilter').value
 let count=0,total=0,checked=0
 for(const group of edgeGroups()){
  const active=enabled.has(group.dataset.origin)
  const boxes=edgeBoxes(group)
  for(const input of group.querySelectorAll('input,button'))input.disabled=!active
  let visible=0,allowed=0
  for(const b of boxes){
   const row=b.closest('.edgeRow')
   const rotation=row.querySelector('[data-rotate]')
   row.hidden=!(group.dataset.search.includes(query)||clean(b.value).includes(query))||
    !!mode&&!({on:b.checked,off:!b.checked,rotate:rotation?.checked})[mode]
   if(!row.hidden)visible++
   if(active&&b.checked)allowed++
  }
  group.hidden=!visible
  if(open&&visible)group.open=!!(query||mode)
  group.querySelector('.tag').textContent=!active?'来源未选':allowed+' / '+boxes.length+' 已授权'
  count+=visible;total+=boxes.length;checked+=allowed
 }
 el('edgeNum').textContent=checked+' / '+total
 el('edgeCount').textContent='显示 '+count+' 个节点'
 el('edgeEmpty').hidden=!!count
}
el('edgeQuery').oninput=el('edgeFilter').onchange=()=>filterEdges(true)
for(const id of ['expand','collapse'])el(id).onclick=()=>{
 for(const g of edgeGroups())if(!g.hidden)g.open=id==='expand'
}
el('approveAllEdges').onclick=()=>{
 let changed=0
 for(const group of edgeGroups()){
  for(const b of edgeBoxes(group)){
   if(!b.disabled&&!b.checked){b.checked=true;changed++}
  }
 }
 if(!changed)return message('当前没有待授权的分发节点。')
 changeRules()
 message('已勾选 '+changed+' 个待授权分发节点，请点击底部「保存匹配规则」生效。')
}
function makeGroup(origin,targets,lines,rule){
 const group=node('details'),summary=node('summary'),tools=node('div','','groupTools')
 group.dataset.origin=origin
 group.dataset.search=clean([origin,...lines.map(x=>names.get(x.id))].join(' '))
 summary.append(node('span',origin),node('span','','tag'))
 group.append(summary,tools)
 for(const [title,on] of [['授权本组可见项',true],['取消本组可见项',false]]){
  const btn=node('button',title);btn.type='button'
  btn.onclick=()=>{
   for(const b of edgeBoxes(group))if(!b.closest('.edgeRow').hidden){
    b.checked=on
    if(!on){const r=b.closest('.edgeRow').querySelector('[data-rotate]');if(r)r.checked=false}
   }
   changeRules()
  }
  tools.append(btn)
 }
 for(const target of targets){
  const row=node('div','','edgeRow'),label=node('label'),b=node('input')
  b.type='checkbox';b.dataset.provider=origin;b.value=target;b.checked=!!rule.cdns?.[origin]?.includes(target)
  label.append(b,target);row.append(label)
  const rotating=!!rule.rotation?.[origin]?.includes(target)
  if(rotating||/^\d+\.\d+\.\d+\.\d+$/.test(new URL(target).hostname)&&lines.some(l=>/^\/live\/cctv\d+(?:hd|md|sd)?\.m3u8$/i.test(new URL(l.url).pathname))){
   const toggle=node('input'),repair=node('label')
   toggle.type='checkbox';toggle.dataset.rotate=origin;toggle.value=target;toggle.checked=rotating
   toggle.setAttribute('aria-label',target+' 智能修复')
   toggle.oninput=()=>{if(toggle.checked)b.checked=true}
   b.oninput=()=>{if(!b.checked)toggle.checked=false}
   repair.append(toggle,'智能修复');row.append(repair)
  }
  group.append(row)
 }
 el('cdnChoices').append(group)
}
function filterCards(page){
 const id=page==='health'?'diagnostics':'candidates'
 const query=clean(el(page+'Query').value),mode=el(page+'Filter').value
 let shown=0
 for(const a of el(id).children){
  a.hidden=!!mode&&!a.dataset.filter.split(' ').includes(mode)||!clean(a.textContent).includes(query)
  if(!a.hidden)shown++
 }
 el(page+'Empty').hidden=!!shown
}
for(const page of ['health','catalog']){
 el(page+'Query').oninput=el(page+'Filter').onchange=()=>filterCards(page)
}
const selected=()=>Array.from(el('providers').querySelectorAll('input:checked'),node=>node.value)
let manual=new Set(),excluded=new Set()
const scopes=()=>Array.from(el('scopes').querySelectorAll('input:checked'),x=>x.value)
function covered(line,dirs){
 const url=new URL(line.url)
 return (!url.search||/^\?(?:id|ch|cid|channel)=[a-z0-9_-]{1,40}$/i.test(url.search))&&line.directories?.some(k=>dirs.includes(k))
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
  const row=box.closest('.sourceRow'),badge=row.querySelector('strong')
  row.dataset.kind=added?'auto':excluded.has(box.value)?'skip':box.checked?'manual':'off'
  badge.textContent={auto:'自动',skip:'已排除',manual:'手选',off:'未选'}[row.dataset.kind]
  badge.className='tag'+(box.checked?' on':'')
 }
 filterGaps()
 filterEdges()
 el('dirty').textContent=dirty?'有未保存的更改':''
 el('undo').disabled=!dirty
 el('managed').textContent=dirs.length?'已选 '+dirs.length+' 个目录 · 自动勾选 '+auto+' 个来源 · 已排除 '+excluded.size+' 个':'仅使用手选来源'
 const origins=selected()
 const lines=origins.flatMap(o=>grouped.get(o).filter(line=>manual.has(o)||covered(line,dirs)))
 el('coverage').textContent='已选 '+origins.length+' 个来源 · 匹配 '+new Set(lines.map(x=>x.id)).size+' 台 · '+new Set(lines.map(x=>x.id+' '+x.url)).size+' 条候选线路'
 el('expires').required=origins.length>0||dirs.length>0
}
function providers(data,status){
 lastData=data
 const rule=data.providers
 const playable=status.channels.filter(c=>['online','fallback','unstable'].includes(c.state)).length
 const checking=status.channels.filter(c=>c.state==='checking').length
 el('saved').textContent='已保存 · 手选 '+rule.origins.length+' 个来源 · 自动接入范围 '+data.automaticOrigins.length+' 个来源 · 匹配 '+(status.auto?.autoMatched||0)+' 台 · 全站可播 '+playable+' 台 · 检测中 '+checking+' 台 · 全自动分发 '+(rule.anyEdge?'已开启':(rule.channelEdges||rule.regionalEdges)&&rule.directories?.length?'部分开启':'未开启')+(status.auto?.checked?' · 最近同步 '+new Date(status.auto.checked).toLocaleTimeString():'')+(rule.until&&Date.parse(rule.until)<=Date.now()?' · 已到期':'')
 const needed=(data.report.directory?.lines||[]).filter(x=>x.needed).map(x=>[x.provider,x.needed])
 const missing=new Set(status.channels.filter(c=>!c.healthy).map(c=>c.id))
 const stamp=JSON.stringify([rule,data.candidates,needed,[...missing]])
 if(dirty||stamp===current)return
 el('expandStations').checked=rule.expand!==false
 el('regionalEdges').checked=rule.regionalEdges===true
 el('channelEdges').checked=rule.channelEdges===true
 el('autoEdges').checked=rule.autoEdges!==false
 el('anyEdge').checked=rule.anyEdge===true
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
 const expanded=new Set(edgeGroups().filter(g=>g.open).map(g=>g.dataset.origin))
 const first=!edgeGroups().length
 el('cdnChoices').replaceChildren()
 el('providers').replaceChildren()
 // Keep dormant saved entries accessible, after sources with current matches.
 for(const [origin,lines] of [...grouped].sort((a,b)=>Number(!!b[1].length)-Number(!!a[1].length))){
  const label=node('label','','sourceRow'),box=node('input'),host=node('span','','host')
  box.type='checkbox';box.value=origin
  host.append(box,origin)
  const matches=[...new Set(lines.map(line=>names.get(line.id)))]
  const gaps=new Set(lines.filter(line=>missing.has(line.id)).map(x=>x.id))
  label.dataset.gap=gaps.size?'yes':'no'
  label.dataset.empty=lines.length?'no':'yes'
  label.dataset.search=clean([origin,...matches].join(' '))
  const hint=node('small',matches.length?matches.join('、'):'暂未匹配频道')
  if(gaps.size)hint.prepend(node('span','可补 '+gaps.size+' 台 ','tag bad'),' ')
  label.append(host,hint,node('strong'))
  el('providers').append(label)
  const targets=new Set([...(rule.cdns?.[origin]||[]),...needed.filter(([o])=>o===origin).map(([,t])=>t)])
  if(targets.size)makeGroup(origin,targets,lines,rule)
 }
 for(const [i,g] of edgeGroups().entries())g.open=expanded.has(g.dataset.origin)||first&&i===0
 el('expires').value=''
 if(rule.until){
  const d=new Date(rule.until)
  el('expires').value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
 }
 preview()
}
el('undo').onclick=()=>{
 if(dirty&&confirm('还原来源、分发节点和自动匹配的所有未保存更改？')){
  dirty=false;current='';providers(lastData,lastData.status)
 }
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
el('batch').onkeydown=e=>{if(e.key==='Enter'&&e.target.type==='search')e.preventDefault()}
el('batch').oninput=e=>{
 if(e.target.type==='search'||e.target.tagName==='SELECT')return
 dirty=true
 if(el('providers').contains(e.target))selectOrigin(e.target.value,e.target.checked)
 preview()
}
el('assist').onclick=()=>{
 for(const box of el('scopes').querySelectorAll('input'))box.checked=true
 for(const id of ['autoEdges','channelEdges','regionalEdges','anyEdge','expandStations'])el(id).checked=true
 if(!el('expires').value||!(Date.parse(el('expires').value)>Date.now())){
  const nextYear=new Date(Date.now()+365*86400000)
  el('expires').value=new Date(nextYear.getTime()-nextYear.getTimezoneOffset()*60000).toISOString().slice(0,16)
 }
 changeRules()
 message('已开启全自动模式（含全部目录、公网 CDN 自动放行及 1 年有效期），请点击底部「保存匹配规则」生效。')
}
el('offScopes').onclick=()=>{
 el('regionalEdges').checked=false
 dirty=true
 el('channelEdges').checked=false
 el('anyEdge').checked=false
 for(const box of el('scopes').querySelectorAll('input'))box.checked=false
 preview()
}
for(const id of ['all','none'])el(id).onclick=()=>{
 dirty=true
 for(const b of el('providers').querySelectorAll('input'))if(!b.closest('.sourceRow').hidden)selectOrigin(b.value,id==='all')
 preview()
}
el('batch').onsubmit=e=>{
 e.preventDefault()
 const origins=[...manual],directories=scopes()
 if(!el('expires').checkValidity()||el('expires').required&&!(Date.parse(el('expires').value)>Date.now())){
  navigate('rules');el('expires').focus();return message('请设置未来的整组授权截止时间。')
 }
 if((origins.length||directories.length)&&!confirm(directories.length?'确认具备所选目录中现有及后续新增来源、手选来源的转播权限和已勾选节点的分发权限？服务器将自动接入，直到授权到期。':'确认已获所选来源的转播权限，并自动接入这些来源后续匹配的频道？'))return
 const cdns={},rotation={}
 for(const box of el('cdnChoices').querySelectorAll('input[data-provider]:checked:enabled'))(cdns[box.dataset.provider]??=[]).push(box.value)
 for(const box of el('cdnChoices').querySelectorAll('input[data-rotate]:checked:enabled'))(rotation[box.dataset.rotate]??=[]).push(box.value)
 if(Object.keys(rotation).length&&!confirm('动态节点允许上游选择新的公网 IP，仅限可信来源的同频道路径和已选协议、端口。确认开启？'))return
 el('batch').inert=true
 update({action:'providers',expand:el('expandStations').checked,origins,directories,excluded:[...excluded],cdns,rotation,regionalEdges:el('regionalEdges').checked,channelEdges:el('channelEdges').checked,autoEdges:el('autoEdges').checked,anyEdge:el('anyEdge').checked,until:origins.length||directories.length?new Date(el('expires').value).toISOString():null}).finally(()=>{el('batch').inert=false})
}
el('address').value=location.origin+'/live.m3u'
el('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(el('address').value);el('copy').textContent='已复制'}
 catch{el('address').select();el('copy').textContent='请手动复制'}
}
function showHealth(data){
 const a=data.auto
 if(a)el("auto").textContent=(a.checked?"公开目录 "+a.directories+"/"+(a.total||3)+" · 匹配 "+a.matched+" 台 · HTTP 候选 "+(a.http||0)+" 台 · HTTPS 候选 "+a.eligible+" 台 · 已批准 "+a.approved+" 台":"正在同步公开目录")+" · 本地清单 "+a.files+" 份"+(a.errors?" · 配置异常 "+a.errors+" 项":"")
 if(a?.checked)el('auto').textContent+=' · 发现 '+a.discoveredLines+' 条线路 · 规则内 '+a.authorizedLines+' 条 · 待确认 '+a.pending.length+' 台 · 最近搜索 '+new Date(a.checked).toLocaleTimeString('zh-CN')
 if(a?.expansion){
  const e=a.expansion
  el('auto').textContent+=' · 新台候选 '+e.found+' · 试播中 '+e.testing+' · 已纳入 '+e.added+'/'+e.limit
 }
 const time=t=>t?new Date(t).toLocaleTimeString('zh-CN'):''
 el('sync').textContent=(data.localError?'本地配置异常 · ':'')+({pending:'订阅搜索中',off:'未开启远程订阅',ok:'订阅同步成功',error:'订阅同步失败'}[data.sync]||'')+(data.syncedAt?' · 上次成功 '+time(data.syncedAt):'')+' · 检测清单更新、分片格式与重复内容，未核验画面台标'
 const configured=data.channels.filter(x=>x.count>0).length
 const live=data.channels.filter(x=>['online','unstable','fallback'].includes(x.state)).length
 el('total').textContent=data.channels.length
 el('live').textContent=live
 el('down').textContent=data.channels.filter(c=>c.state==='offline').length
 for(const id of ['checking','expired'])el(id).textContent=data.channels.filter(c=>c.state===id).length
 for(const box of document.querySelectorAll('#metrics>div')){
  box.onclick=()=>{navigate('health');el('healthFilter').value=box.dataset.filter||'';el('healthQuery').value='';filterCards('health')}
 }
 const offline=data.channels.filter(c=>c.state==='offline')
 el('retryOffline').disabled=!offline.length
 const pendingEdges=data.channels.reduce((n,c)=>n+(c.needsGrant||0),0)
 el('jumpEdges').hidden=!pendingEdges
 if(pendingEdges)el('jumpEdges').textContent='待授权分发节点 ('+pendingEdges+')'
 el('jumpEdges').onclick=()=>{navigate('edges');el('edgeFilter').value='off';el('edgeQuery').value='';filterEdges(true)}
 el('exportHealth').onclick=()=>{
  const rows=data.channels.filter(c=>!['online','fallback'].includes(c.state)).map(c=>[
   names.get(c.id),({offline:'离线',checking:'复检中',empty:'缺源',expired:'到期'})[c.state]||c.state,
   c.checked?time(c.checked):'',hostSummary(c),'本轮 '+(c.count||0)+' 条','候选 '+(c.queued||0)+' 条',c.reason,c.lines?.join(' / ')
  ].filter(Boolean).join(' · '))
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([['待处理 '+rows.length+' 台',...rows].join('\n')],{type:'text/plain;charset=utf-8'}))
  a.download='qingkong-offline.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 el('waiting').textContent=data.channels.filter(c=>c.state==='empty').length
 el('totals').textContent='目录共 '+data.channels.length+' 台 · 已配置 '+configured+' 台 · 可播放 '+live+' 台。'+(live?'':'当前播放列表为空。')
}
function hostSummary(c){
 if(!c.entryHosts)return ''
 return c.entryHosts===1&&c.count+(c.queued||0)>1?'所有线路共用 1 个入口主机，建议补充其他来源':'入口主机 '+c.entryHosts+' 个'
}
function render(data,status){
 showHealth(status)
 providers(data,status)
 el('summary').textContent='最近更新 '+new Date().toLocaleTimeString('zh-CN')+' · 每 5 秒刷新'
 for(const key of ['rows','candidates','diagnostics'])el(key).replaceChildren()
 if(!data.rows.length)el('rows').textContent='暂无手动配置。文件导入的线路可在「频道监测」中查看。'
 for(const row of data.rows){
  const info=data.report[row.key]
  const result=Date.parse(row.until)<=Date.now()?'已过期':info?.reason||info?.lines?.map(l=>l.ok?l.ms+' ms · '+l.kbps+' kbps':l.reason).join(' / ')||(info?'匹配 '+info.count+' 台':'等待检测')
  card('rows',names.get(row.id)+' · '+(row.priority===1?'主':'备')+' · '+new URL(row.url).origin,result+' · 到期 '+new Date(row.until).toLocaleString(),{
   编辑:()=>form(row),删除:()=>{if(confirm('删除该线路或订阅？'))update({remove:true,key:row.key})}
  })
 }
 el('catalogTitle').textContent='公开目录候选 · '+data.candidates.length+' 条'
 for(const entry of data.candidates)card('candidates',names.get(entry.id)+' · '+new URL(entry.url).origin,entry.height?entry.height+'p':'画质未知',{填入:()=>form(entry)}).dataset.filter=entry.height>=1080?'hd full':entry.height>=720?'hd':''
 for(const c of status.channels){
  const state={empty:'未接入',online:'正常',unstable:'连接不稳',checking:'检测中',fallback:'已切换备用',offline:'离线',expired:'到期'}[c.state]
  const art=document.createElement('article')
  art.dataset.filter=({online:'good',fallback:'good',unstable:'good bad',offline:'bad offline',expired:'bad expired'})[c.state]||c.state
  const head=node('div','','diag-head')
  const badge=node('span',state,'tag '+(['online','fallback'].includes(c.state)?'on':['offline','expired','unstable'].includes(c.state)?'bad':''))
  head.append(node('strong',names.get(c.id)||c.id),badge)
  if(c.needsGrant){
   const fix=node('button','去授权分发节点 ('+c.needsGrant+')','diag-action')
   fix.type='button'
   fix.onclick=()=>{navigate('edges');el('edgeFilter').value='off';el('edgeQuery').value=names.get(c.id)||c.id;filterEdges(true)}
   head.append(fix)
  }
  const summary=[hostSummary(c),c.timeouts?c.timeouts+' 条超时，后台轮换检测':'',c.needsGrant?c.needsGrant+' 条需分发授权':'',!c.lines?.length?c.reason:'',c.format,c.duplicates?'合并重复线路 '+c.duplicates+' 条':'',c.mediaHosts?'分片主机 '+c.mediaHosts+' 个':'',c.reserve?.costPercent!=null?'分片下载耗时占片长 '+c.reserve.costPercent+'%'+(c.reserve.stressed?' · 持续偏慢':''):'',c.reserve?.levels?.length?'画质 '+c.reserve.levels.map(h=>h+'p').join(' / '):'',c.reserve?'缓存 '+c.reserve.seconds+' 秒 · 预取备用 '+c.reserve.standby+' 片':'',c.reserve?.pendingSeconds?'待播储备 '+c.reserve.pendingSeconds+' 秒':'',c.reserve?.edgeRecoveredAt?'节点恢复 '+new Date(c.reserve.edgeRecoveredAt).toLocaleTimeString():'',c.reserve?.switchedAt?'上次切换 '+new Date(c.reserve.switchedAt).toLocaleTimeString()+(c.reserve.gapMs==null?' · 时间差未知':' · 时间差 '+c.reserve.gapMs+' ms'):'',c.count?c.count+' 条线路':'',c.queued?'另有 '+c.queued+' 条候选轮换检测':'',c.healthy>1?'可用备用 '+(c.healthy-1)+' 条'+(c.mediaHosts===1?'（共用分片主机）':''):c.healthy===1?(c.recentEdge?'单源 · 已保留其他分发节点':'单源 · 持续查找备用'):'',c.ms?c.ms+' ms · '+c.kbps+' kbps':'',c.checked?new Date(c.checked).toLocaleTimeString():''].filter(Boolean).join(' · ')
  art.append(head,node('small',summary))
  if(c.lines?.length)art.append(node('div',c.lines.join(' / '),'diag-lines'))
  el('diagnostics').append(art)
 }
 filterCards('health');filterCards('catalog')
}
el('retryOffline').onclick=()=>update({action:'retryOffline'})
let requestNumber=0
async function update(change){
 if(loading&&!change)return
 loading=true
 const request=++requestNumber
 try{
  const response=await fetch('/api/manage',{headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},method:change?'POST':'GET',body:change?JSON.stringify(change):undefined})
  if(!response.ok)throw Error(({429:'请等待一分钟再复测',401:'管理密钥无效',503:'后台未初始化，请先运行 setup-admin.sh',409:'线路重复或已被修改'})[response.status]||'保存或读取失败，请检查地址、域名、到期时间和权限。')
  const data=await response.json()
  if(request!==requestNumber)return
  const status=data.status
  for(const row of status.additions||[]){
   if(names.has(row[0]))continue
   const [id,brand,title]=row
   names.set(id,brand+' '+title);channels.push(row)
   el('channel').add(new Option(names.get(id),id))
   for(const key of ['guests','rights']){
    if(el(key+'List').querySelector('output')){
     const r=selection(key)
     options(key,r.access,r.include,r.exclude)
    }
   }
  }
  drawAccounts(data.audience)
  if(change?.action==='providers'){dirty=false;current=''}
  render(data,status)
  if(change){if(!change.action)reset();message(change.action==='revoke'?'该账号所有设备已退出':change.action==='retryOffline'?'已安排轮检，受限线路保留冷却时间。':['account','public'].includes(change.action)?'观看权限已保存。':'已保存，后台正在检测。')}
  el('login').hidden=true
  document.querySelector('main').hidden=false
  if(!timer)timer=setInterval(()=>update(),5000)
  return true
 }catch(e){if(request===requestNumber)message(e.message)}
 finally{if(request===requestNumber)loading=false}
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
function liveIds(){
 return (lastData?.status?.channels||[]).filter(c=>['online','fallback'].includes(c.state)).map(c=>c.id)
}
function options(id,access,include=[],exclude=[]){
 const root=el(id),list=el(id+'List')
 root.replaceChildren()
 list.innerHTML='<div class="filters"><input type="search" placeholder="搜索频道、地区或分组"><label><input type="checkbox">只看已选</label><button type="button" data-pick="1">全选当前</button><button type="button" data-pick="0">取消当前</button><output></output></div><div class="stationGrid"></div>'
 const [search,only]=list.querySelectorAll('input'),grid=list.lastElementChild
 const rows=channels.map(([key,,,g])=>{
  const label=document.createElement('label'),box=document.createElement('input')
  box.type='checkbox';box.value=key;box.dataset.group=g
  box.checked=!exclude.includes(key)&&(access.includes(g)||include.includes(key))
  label.append(box,names.get(key));grid.append(label)
  return {box,label,g,text:[key,names.get(key),groups[g]].join(' ').toLowerCase()}
 })
 const groupStats=[]
 function filter(){
  const term=search.value.trim().toLowerCase()
  for(const r of rows)r.label.hidden=(only.checked&&!r.box.checked)||!r.text.includes(term)
  list.querySelector('output').textContent='已选 '+rows.filter(r=>r.box.checked).length+' / '+rows.length+' 台'
  for(const {g,count} of groupStats){
   const items=rows.filter(r=>r.g===g)
   count.textContent=items.filter(r=>r.box.checked).length+'/'+items.length
  }
 }
 for(const btn of list.querySelectorAll('[data-pick]'))btn.onclick=()=>{
  const on=btn.dataset.pick==='1'
  for(const r of rows)if(!r.label.hidden)r.box.checked=on
  filter()
 }
 search.oninput=filter;list.onchange=filter
 groups.slice(0,-2).forEach((g,i)=>{
  const l=document.createElement('label'),wrap=document.createElement('span'),b=document.createElement('input'),count=document.createElement('small')
  b.type='checkbox';b.value=i;b.checked=access.includes(i)
  b.onchange=()=>{for(const r of rows)if(r.g===i)r.box.checked=b.checked;filter()}
  wrap.append(b,g)
  l.append(wrap,count);root.append(l)
  groupStats.push({g:i,count})
 })
 filter()
}
function selection(id){
 const access=Array.from(el(id).querySelectorAll(':checked'),x=>Number(x.value))
 const include=[],exclude=[]
 for(const box of el(id+'List').querySelectorAll('[data-group]')){
  if(box.checked!==access.includes(Number(box.dataset.group)))(box.checked?include:exclude).push(box.value)
 }
 return {access,include,exclude}
}
function totalAccess(u){
 return channels.filter(([id,,,g])=>!u.exclude.includes(id)&&(u.include.includes(id)||u.access.includes(g))).length
}
function drawAccounts(data){
 const stamp=JSON.stringify(data)
 if(stamp===lastAudience)return
 lastAudience=stamp
 options('guests',data.public,data.include,data.exclude)
 el('people').replaceChildren()
 if(!data.users.length)el('people').textContent='暂无观看账号'
 for(const u of data.users){
  const groupNames=u.access.map(i=>groups[i]).filter(Boolean)
  const desc=['账号授权 '+totalAccess(u)+' 台',groupNames.length?'整组：'+groupNames.join('、'):'仅单台授权','同时可看公开频道'].join(' · ')
  const item=card('people',u.name+(u.disabled?' · 已停用':''),desc,{
   编辑:()=>{el('person').scrollIntoView({block:'center'});editingDisabled=u.disabled;el('uname').value=u.name;el('uname').readOnly=true;el('accountMode').textContent='正在编辑：'+u.name;el('accountMode').className='tag bad';options('rights',u.access,u.include,u.exclude);el('pwd').value=''},
   [u.disabled?'启用':'停用']:()=>update({...u,action:'account',disabled:!u.disabled}),
   退出所有设备:()=>confirm('让 '+u.name+' 的所有设备退出登录？')&&update({action:'revoke',name:u.name}),
   删除:()=>confirm('删除 '+u.name+' 的观看账号？')&&update({...u,action:'account',remove:true})
  })
  const tag=node('span',u.disabled?'已停用':'正常','tag '+(u.disabled?'bad':'on'))
  item.firstChild.textContent=u.name+'  '
  item.firstChild.after(tag)
 }
}
const allGroupIndexes=()=>groups.slice(0,-2).map((_,i)=>i)
el('guestsAll').onclick=()=>options('guests',allGroupIndexes())
el('guestsLive').onclick=()=>options('guests',[],liveIds())
el('guestsNone').onclick=()=>options('guests',[])
el('useSuggested').onclick=()=>options('guests',[],JSON.parse(lastAudience).suggested)
el('rightsAll').onclick=()=>options('rights',allGroupIndexes())
el('rightsLive').onclick=()=>options('rights',[],liveIds())
el('rightsNone').onclick=()=>options('rights',[])
el('savePublic').onclick=()=>{
 const rules=selection('guests')
 if(confirm('将公开 '+totalAccess(rules)+' 个频道。其余频道需要账号授权，确认保存？'))update({action:'public',...rules})
}
function clearAccount(){editingDisabled=false;el('person').reset();el('uname').readOnly=false;el('accountMode').textContent='新建账号';el('accountMode').className='tag on';options('rights',[])}
clearAccount()
el('newPerson').onclick=clearAccount
el('person').onsubmit=async e=>{
 e.preventDefault()
 if(!el('uname').readOnly&&JSON.parse(lastAudience).users.some(u=>u.name===el('uname').value)){
  message('账号已存在，请点击该账号的编辑按钮。')
  return
 }
 const ok=await update({action:'account',name:el('uname').value,password:el('pwd').value,...selection('rights'),disabled:editingDisabled})
 if(ok)clearAccount()
}
