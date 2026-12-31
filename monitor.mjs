import {mediaKind,startup,videoPTS} from './media.mjs'
import {variants} from './quality.mjs'
import {stageStations,restoreStations,additions} from './expansion.mjs'
import {stationCandidates,expedite,automatic,discover,stats,candidates,matchProviders,loadCatalogCache} from './auto.mjs'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {ids,local,parse} from './sources.mjs'
import {feeds} from './feeds.mjs'
import {entries,providers} from './management.mjs'
import {stationPlaylist,request,checkTarget,readText,contradicts} from './network.mjs'

// Signed playlist addresses never enter JSON reports or public status.
const selectedVariant=Symbol('verified variant')
const delivery=Symbol('media endpoint')
const verified=Symbol('verified playlist'),progress=Symbol('live progress')
export function trackProgress(result,previous,now=Date.now()){
 const mark=result[progress],old=previous?.[progress]
 if(!mark)return result
 mark.sameSince=old?.sample===mark.sample?old.sameSince:now
 if(mark.sample&&now-mark.sameSince>=mark.window)return {ok:false,reason:'直播分片重复',[progress]:mark}
 mark.since=old?.value===mark.value?old.since:now
 if(now-mark.since>=mark.window&&mark.sequenceKnown)return {ok:false,reason:'直播清单停止更新',[progress]:mark}
 return result
}
// Keep provisional checks out of both playback and the failover pool.
// A forced refresh of the same segment does not count as another round.
export function qualify(next,previous,now=Date.now()){
 const result=trackProgress(next,previous,now)
 if(!result.ok)return result
 const mark=result[progress],old=previous?.[progress]
 if(!mark||!mark.sample||result.format==='Audio'){
  return {ok:false,reason:!mark?'直播已结束':result.format==='Audio'?'只有音频':'视频分片过短'}
 }
 const continuous=(previous?.ok||previous?.pending)&&old?.rounds&&now-old.advanced<90000&&previous.format===result.format
 mark.videoSeen=mark.video||!!(continuous&&old.videoSeen)
 const moved=continuous&&mark.sample!==old.sample&&mark.value!==old.value&&
  (!old.sequenceKnown||!mark.sequenceKnown||mark.tail>old.tail)
 const reset=continuous&&old.sequenceKnown&&mark.sequenceKnown&&mark.tail<old.tail
 if(!continuous||reset){
  mark.rounds=1
  mark.advanced=now
 }else{
  const advance=moved&&now-old.advanced>=6000&&mark.sample!==old.prior
  mark.rounds=advance?Math.min(3,old.rounds+1):old.rounds
  mark.advanced=advance?now:old.advanced
  mark.prior=advance?old.sample:old.prior
  if(now-mark.advanced>=Math.min(75000,mark.window))return {ok:false,reason:'直播进度停滞'}
 }
 const needed=ECO?(result.format!=='TS'||mark.videoSeen?1:2):3
 if(mark.rounds>=needed){
  if(result.format==='TS'&&!mark.videoSeen)return {ok:false,reason:'未检测到视频时间戳'}
  return result
 }
 return {...result,ok:false,pending:true,reason:'直播稳定性验证 '+mark.rounds+'/'+needed}
}
const ECO=process.env.TV_ECO_MODE==='1'
const IDLE_SLEEP_MS=180000
let lastActivity=Date.now(),sleeping=false
export function touchActivity(){
 lastActivity=Date.now()
 if(sleeping){
  sleeping=false
  const now=Date.now()
  for(const s of Object.values(config))if(s&&valid(s))s.confirmedAt=now
  poll()
 }
}
export function published(id,now=Date.now()){
 const s=config[id]
 if(!s||!(Date.parse(s.until)>now))return false
 if(ECO&&sleeping)return true
 return s.confirmedAt>now-(ECO?360000:90000)
}
export const poolsById=new Map()
export const config=Object.create(null)
const valid=s=>s&&Date.parse(s.until)>Date.now()
const details={},subCache=new Map(),checks=new Map(),urgent=new Set()
let ownOrigin,sync='off',syncedAt=0,localError=false,busy=false,startedAt=Date.now()
export function status(){
 const warming=!stats.checked||Date.now()-startedAt<45000
 return {warming,additions,auto:stats,sync,syncedAt,localError,channels:ids.map(id=>{
  const row=details[id]||{state:'empty'}
  const state=config[id]&&!valid(config[id])?'expired':config[id]&&!published(id)?'checking':row.state
  const reason=state==='empty'?(stats.pending.includes(id)?'候选未确认':localError?'配置读取失败':sync==='error'?'订阅同步异常':stats.restricted.includes(id)?'仅有地区限制线路':!stats.checked?'目录同步中':stats.multicastOnly.includes(id)?'仅发现组播，需转为 HLS':stats.directories<stats.total?'目录不完整，等待重试':'暂无匹配线路'):state==='expired'?'授权到期':row.reason
  return {id,...row,state,reason}
 })}
}
function reason(e){
 if(e.message==='HTTP 451')return '上游访问受限'
 if(/^HTTP \d{3}$/.test(e.message))return e.message
 if(e.name==='AbortError'||e.name==='TimeoutError'||e.code==='ETIMEDOUT')return '连接超时'
 if(/CERT|TLS|SSL/.test(e.code||''))return '证书验证失败'
 if(['ENOTFOUND','EAI_AGAIN'].includes(e.code))return '域名解析失败'
 return ({expiredLink:'上游地址已失效',mismatch:'上游跳转与频道不符',region:'上游地区限制',redirect:'重定向次数过多',downgrade:'拒绝降级至 HTTP',blocked:'禁止访问内网',too_big:'清单过大',format:'无效 HLS 清单',cdn:'CDN 未授权',segment:'分片无效',empty:'清单缺少分片',list:'无匹配频道或清单格式错误'})[e.message]||'连接或配置异常'
}
export async function measure(s,send=request,child=null){
 const signal=child?.signal||AbortSignal.timeout(12000)
 const start=performance.now()
 let stage='入口清单'
 let url=new URL(child?.url||s.url),entry=child?.entry
 try{
  for(let i=child?.depth||0;i<3;i++){
   if(contradicts(s.channelId,url))throw Error('mismatch')
   stage=i?'画质清单':'入口清单'
   const response=await send(url,{signal,own:s.own,source:s})
   if(!i&&!s.own&&response.url&&response.url!==s.url)entry={url:response.url,edge:response.edge,expires:Date.now()+45000}
   if(response.edge)s={...s,edge:response.edge}
   if(response.url)url=new URL(response.url)
   if(contradicts(s.channelId,url))throw Error('mismatch')
   const body=(await readText(response)).trim()
   if(!body.startsWith('#EXTM3U')){
    if(/not available in your (area|region|country)|地区限制|区域限制/i.test(body))throw Error('region')
    throw Error('format')
   }
   if(!s.own&&/^#EXT-X-ENDLIST\s*$/m.test(body))return {ok:false,reason:'直播已结束',stage}
   const refs=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
   const master=body.includes('#EXT-X-STREAM-INF:')
   if(!refs.length||!master&&!body.includes('#EXTINF:'))throw Error('empty')
   if(master)s=stationPlaylist(s,url,body)
   if(master&&!body.includes('AUDIO=')){
    const levels=variants(body,url,s,true)
    if(levels.length>1){
     const ranked=levels.filter(x=>x.height<=1080).concat(levels.filter(x=>x.height>1080))
     // Keep a second HD route while reserving an attempt for lower bandwidth.
     const choices=ranked.slice(0,2)
     const lower=ranked.slice(2).find(x=>x.height<ranked[0].height)||ranked[2]
     if(lower)choices.push(lower)
     let failed
     for(const l of choices){
      const attempt=await measure(s,send,{signal:AbortSignal.any([signal,AbortSignal.timeout(4800)]),depth:i+1,url:l.url,entry})
      if(attempt.ok)return {...attempt,preferred:l.height,[selectedVariant]:l.url.href,repair:failed?(l.height===ranked[0].height?'已切换同画质备用地址':'已避开故障画质'):attempt.repair}
      if(['上游地区限制','上游访问受限','HTTP 401','HTTP 403'].includes(attempt.reason)||signal.aborted)return attempt
      failed=attempt
     }
     return failed
    }
   }
   for(const ref of [...refs,...Array.from(body.matchAll(/URI="([^"]+)"/g),m=>m[1])]){
    checkTarget(s,new URL(ref,url))
   }
   const base=url,listedAt=Date.now()
   url=new URL(master?refs[0]:refs.at(-1),url)
   if(master)continue
   stage='视频分片'
   const segStart=performance.now()
   let repair,index=refs.length-1
   const sampleLimit=ECO?32768:65536
   const sample=async(target,limit)=>{
    let res
    const opts={signal:limit,own:s.own,source:s}
    try{res=await send(target,{...opts,headers:{Range:'bytes=0-'+(sampleLimit-1)}})}
    catch(e){
     if(!/^HTTP (400|416)$/.test(e.message))throw e
     repair='已切换普通分片请求'
     res=await send(target,opts)
    }
    let size=0
    const chunks=[]
    for await(const chunk of res.body){
     const data=chunk.subarray(0,sampleLimit-size)
     chunks.push(data)
     size+=data.length
     if(size>=sampleLimit)break
    }
    return {res,size,sampleBytes:Buffer.concat(chunks)}
   }
   let picked
   try{
    // Keep part of the route budget for the last completed segment.
    const limit=index>0?AbortSignal.any([signal,AbortSignal.timeout(3000)]):signal
    picked=await sample(url,limit)
   }catch(e){
    if(index===0||signal.aborted||!(reason(e)==='连接超时'||/^HTTP (404|410|500|502|503|504)$/.test(e.message)))throw e
    url=new URL(refs[--index],base)
    picked=await sample(url,signal)
    repair='最新分片暂缺，前一片可达'
   }
   const {res,size,sampleBytes}=picked
   const type=res.headers.get('content-type')||''
   const format=mediaKind(sampleBytes,body,type)
   const address=new URL(res.url||url)
   const endpoint={host:address.hostname,playlist:base.href,segment:address.href}
   const sampleHash=size>=4096?createHash('sha256').update(sampleBytes).digest('hex'):null
   const ms=Math.max(1,Math.round(performance.now()-start))
   const segMs=Math.max(1,Math.round(performance.now()-segStart))
   const sequence=body.match(/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m)?.[1]
   const target=Number(body.match(/^#EXT-X-TARGETDURATION:(\d+)/m)?.[1]||10)
   const mark=!body.includes('#EXT-X-ENDLIST')?{
    video:format==='TS'&&Number.isFinite(videoPTS(sampleBytes)),sample:sampleHash,sequenceKnown:!!sequence,tail:Number(sequence)+index,
    value:createHash('sha256').update((sequence===undefined?'':Number(sequence)+index)+' '+url.pathname).digest('hex'),
    window:Math.max(75000,Math.min(300000,target*5000))
   }:undefined
   // A scoped single-rendition master has no alternative level to lose.
   // Reuse its verified media endpoint instead of repeating the redirect chain.
   const direct=i===1&&s.edge===base.href&&base.pathname.startsWith('/163189/')&&!!s.channelEdge
   if(direct)entry={url:base.href,edge:s.edge,expires:listedAt+45000}
   const initial=(!i||direct)&&format==='TS'&&!repair&&body.length<=32768&&!s.own?
    {body,base:base.href,edge:s.edge,expires:listedAt+Math.min(12000,target*900)}:undefined
   return {ok:true,ms,format,[startup]:initial,[delivery]:endpoint,[progress]:mark,[verified]:entry,repair:repair||(s.edge?'已自动跟随动态节点':undefined),kbps:Math.round(size*8/segMs)}
  }
  throw Error('format')
 }catch(e){return {ok:false,reason:reason(e),stage,...(e.needed?{needed:e.needed,provider:new URL(s.url).origin}:{})}}
}
export async function recover(source,previous,send=request,budget=12000){
 const result=await measure(source,send,{signal:AbortSignal.timeout(budget)})
 const missing=['HTTP 404','HTTP 410'].includes(result.reason)&&previous?.entry?.expires>Date.now()
 if(result.ok||!valid(source)||(!previous&&result.reason!=='上游跳转与频道不符'))return result
 if(!missing&&!['上游跳转与频道不符','连接超时','连接或配置异常','HTTP 502','HTTP 503','HTTP 504','CDN 未授权','无效 HLS 清单','分片无效'].includes(result.reason))return result
 // A directory may hand out a different edge on every lookup. Test the
 // last verified entry against today's policy before dropping a live stream.
 for(const entry of [previous?.entry,previous?.reserveEdge]){
  if(!entry||entry.expires<=Date.now()-90000||!valid(source))continue
  if(entry===previous.reserveEdge&&entry.expires<=Date.now())continue
  const pinned=await measure(source,(url,options)=>send(url.href===source.url?new URL(entry.url):url,{
   ...options,source:entry.edge?{...source,edge:entry.edge}:source
  }))
  if(['上游地区限制','上游访问受限','HTTP 401','HTTP 403'].includes(pinned.reason))return pinned
  if(pinned.ok)return {...pinned,[verified]:{...entry,...pinned[verified],expires:Date.now()+45000},repair:'新节点异常，原节点复测通过'}
 }
 if(missing||!valid(source)||result.reason==='连接超时')return result
 const retry=await measure(source,send)
 if(retry.reason==='上游地区限制')return retry
 return retry.ok?{...retry,repair:retry.repair||'重试后恢复'}:result
}
export function report(){
 const rows={}
 for(const [key,val] of subCache)rows[key]={reason:val.reason,count:Object.keys(val.data).length,checked:val.checked}
 for(const result of checks.values())if(result.key)(rows[result.key]??={lines:[]}).lines?.push(result)
 return rows
}
export function fail(id,source){
 if(!source||!config[id]||fingerprint(config[id])!==fingerprint(source))return
 urgent.add(id)
}
function fingerprint(s){return JSON.stringify([s.url,s.origins||[],s.rotation||[],s.autoEdge,...(s.channelEdge?[s.channelEdge]:[]),...(s.anyEdge?[s.anyEdge]:[]),s.key])}
export function routeCost(result){
 const base=(result.avgMs||result.ms||0)+(result.penalty||0)*1200
 const qualityBonus=result.preferred>=1080?150:result.preferred>=720?80:0
 const speedBonus=result.kbps>=8000?200:result.kbps>=4000?120:0
 const speedPenalty=result.kbps>0&&result.kbps<1800?Math.round((1800-result.kbps)*0.6):0
 return Math.max(0,base+speedPenalty-qualityBonus-speedBonus)
}
export function uniqueRoutes(lines){
 const playlists=new Set(),segments=new Set()
 return lines.filter(({result})=>{
  const edge=result[delivery]
  if(!edge)return true
  const duplicate=playlists.has(edge.playlist)||segments.has(edge.segment)
  playlists.add(edge.playlist);segments.add(edge.segment)
  return !duplicate
 })
}
export function choose(lines){
 return lines.filter(l=>l.result.ok&&valid(l.source)).sort((a,b)=>a.source.priority-b.source.priority||routeCost(a.result)-routeCost(b.result))[0]
}
export function stableChoice(checked,old,force=false){
 const current=old&&checked.find(x=>x.result.ok&&valid(x.source)&&fingerprint(x.source)===fingerprint(old))
 if(force&&current){
  const backup=choose(uniqueRoutes([current,...checked.filter(x=>x!==current&&x.result.ok&&valid(x.source))]).slice(1))
  if(backup){current.result.streak=0;return backup}
 }
 const best=choose(checked)
 if(current&&current!==best){
  if(!best)return current
  if((best.result.streak||0)<2)return current
  if(current.source.priority===best.source.priority){
   const oldCost=routeCost(current.result),gain=oldCost-routeCost(best.result)
   if((best.result.streak||0)<3||gain<Math.max(600,oldCost*0.35))return current
  }
 }
 return best
}
// Retain one different, recently verified delivery node under the same policy.
export function recentEdge(previous,source,entry){
 if(!entry||!previous||fingerprint(previous)!==fingerprint(source)||!valid(source))return
 return [previous.entry,previous.reserveEdge].find(e=>e&&e.expires>Date.now()&&
  new URL(e.url).hostname!==new URL(entry.url).hostname)
}
// Revisit persistently broken endpoints less often so they cannot monopolize
// probe slots reserved for working streams and newly discovered candidates.
export function probeDelay(result,solo){
 if(!result)return 0
 if(result.pending)return 12000
 if(['上游地区限制','上游访问受限','HTTP 401','HTTP 403'].includes(result.reason))return ECO?900000:300000
 if(result.ok)return ECO?300000:(solo&&result[verified]?15000:30000)
 return Math.min(ECO?600000:(solo&&result.reason==='连接超时'?45000:120000),15000*2**Math.min(3,Math.max(0,(result.failures||1)-1)))
}
// Bound actual network work, not the number of channels with up-to-date policy.
const running=new Map(),waiting=[],urgentWait=[],confirming=[]
let probing=0,scheduled=false,isPublic=()=>false,publicProbes=0
const loads=new Map()
const MAX_PROBES=Math.max(2,Math.min(32,Number(process.env.TV_MAX_PROBES)||12))
const WINDOW_SIZE=Math.max(3,Math.min(16,Number(process.env.TV_PROBE_WINDOW)||(ECO?4:6)))
// Two independent entry timeouts on one host should not tie up all
// twelve slots. Keep one background recovery probe and allow urgent work.
export function hostHealth(){
 const records=new Map()
 return {
  slow(host,now=Date.now()){return records.get(host)?.until>now},
  note(host,id,result,now=Date.now()){
   if(result.ok){records.delete(host);return}
   if(result.stage!=='入口清单'||!['连接超时','HTTP 502','HTTP 503','HTTP 504','域名解析失败'].includes(result.reason))return
   const old=records.get(host)
   const shared=old&&now-old.at<45000&&old.id!==id
   records.delete(host)
   records.set(host,{id,at:now,until:shared?now+30000:old?.until||0})
   if(records.size>512)records.delete(records.keys().next().value)
  }
 }
}
const health=hostHealth()
// Batch each poll before allocating slots so the first slow host cannot
// monopolize the queue. Fill idle capacity even for a single-provider list.
function dispatch(){
 scheduled=false
 while(probing<MAX_PROBES&&(urgentWait.length||confirming.length||waiting.length)){
  // Give public channels two slots under contention, still within the
  // global limit. Idle slots remain available to all other channels.
  const priorityList=publicProbes<2&&[urgentWait,confirming,waiting].find(queue=>queue.some(job=>job.public&&
   (queue!==waiting||!loads.get(job.host)||!health.slow(job.host))))
  const list=priorityList||(urgentWait.length?urgentWait:confirming.length?confirming:waiting)
  let index=-1,min=Infinity
  for(let i=0;i<list.length;i++){
   if(priorityList&&!list[i].public)continue
   const n=loads.get(list[i].host)||0
   if(n&&list===waiting&&health.slow(list[i].host))continue
   if(n<min){min=n;index=i}
   if(!min)break
  }
  if(index<0)break
  const [{host,resolve}]=list.splice(index,1)
  loads.set(host,min+1)
  probing++
  resolve()
 }
}
async function limited(id,pool,source,fn,priority=false,waitMs=0){
 const host=new URL(source.url).hostname
 const guest=isPublic(id)
 const acquired=await new Promise(resolve=>{
  const list=priority==='confirm'?confirming:priority?urgentWait:waiting
  // Never hold the active check cycle behind a long backup queue.
  let timer
  const job={host,public:guest,resolve:()=>{if(guest)publicProbes++;clearTimeout(timer);resolve(true)}}
  list.push(job)
  if(waitMs)timer=setTimeout(()=>{
   const pos=list.indexOf(job)
   if(pos<0)return
   list.splice(pos,1)
   resolve(false)
  },waitMs)
  if(!scheduled){scheduled=true;queueMicrotask(dispatch)}
 })
 if(!acquired)return null
 try{
  if(poolsById.get(id)===pool&&valid(source)){
   const result=await fn(health.slow(host))
   if(poolsById.get(id)===pool)health.note(host,id,result)
   return result
  }
  return {ok:false,reason:'授权到期'}
 }finally{
  const remaining=loads.get(host)-1
  if(remaining)loads.set(host,remaining)
  else loads.delete(host)
  if(guest)publicProbes--
  probing--
  dispatch()
 }
}
// Keep the playing route and working reserves. Use vacant slots for untested
// directory entries, then retry due failures, oldest first. Keep cooldown
// history outside the window until a route leaves the authorized directory.
// Give slow single-source stations and every third retry a full probe.
export function probeBudget(last,alternatives,primary){
 if(primary||!alternatives||last?.ok)return 12000
 if(!last)return 7000
 if(last.reason!=='连接超时'||last.failures%3===2)return 12000
 return 4500
}
const pooled=s=>['directory','import','local'].includes(s.key)||s.fromList
export function probeWindow(lines,current,lookup,now=Date.now()){
 const groups=new Map(),selected=new Set()
 for(const s of lines){
  if(!pooled(s)){selected.add(s);continue}
  if(!groups.has(s.key))groups.set(s.key,[])
  groups.get(s.key).push(s)
 }
 for(const group of groups.values())for(const s of windowFor(group,current,lookup,now))selected.add(s)
 return lines.filter(s=>selected.has(s))
}
function windowFor(lines,current,lookup,now){
 const directory=lines
 if(directory.length<=WINDOW_SIZE)return lines
 const rank=directory.map(s=>{
  const r=lookup(s)
  const due=r&&(r.retry||now-r.checked>=retryInterval(r,false))
  const tier=s.url===current?.url?0:r?.ok||r?.pending?1:!r?2:due?3:4
  return {s,tier,time:tier===3?r.checked:0}
 })
 rank.sort((a,b)=>a.tier-b.tier||a.time-b.time)
 // Do not let a single unresponsive host occupy all new slots.
 const selected=new Set(),hosts=new Set()
 for(const {s,tier} of rank){
  const host=new URL(s.url).hostname
  if(tier===4||tier>1&&hosts.has(host))continue
  selected.add(s);hosts.add(host)
  if(selected.size===WINDOW_SIZE)break
 }
 for(const {s} of rank){
  if(selected.size===WINDOW_SIZE)break
  selected.add(s)
 }
 return lines.filter(s=>selected.has(s))
}
// A rotating provider can send the second admission check to a broken
// node. Recheck the already validated endpoint under the same grant.
export function admissionEntry(result,now=Date.now()){
 const entry=result?.[verified]
 return (result?.pending||result?.ok)&&entry?.expires>now?{entry}:null
}
// A short-lived redirect can choose a different encoder on every request.
// Keep one timeline for admission, without extending the entry's lifetime.
export async function confirmRoute(source,history,send=request,budget=12000){
 if(!valid(source))return {ok:false,reason:'授权到期'}
 const entry=history?.pending&&admissionEntry(history)?.entry
 if(!entry||Date.now()-history[progress].advanced>=24000)return recover(source,null,send,budget)
 const scoped=entry.edge?{...source,edge:entry.edge}:source
 let url
 try{url=checkTarget(scoped,new URL(entry.url))}
 catch{return recover(source,null,send,budget)}
 const start=performance.now()
 const next=await measure(scoped,send,{url,entry,signal:AbortSignal.timeout(Math.min(budget,4800))})
 if(next.ok){
  if(next[verified]?.url===entry.url)next[verified]=entry
  return next
 }
 if(!['连接超时','连接或配置异常','HTTP 404','HTTP 410','HTTP 500','HTTP 502','HTTP 503','HTTP 504','无效 HLS 清单','分片无效'].includes(next.reason))return next
 const left=Math.floor(budget-(performance.now()-start))
 if(left<1000||!valid(source))return next
 return measure(source,send,{signal:AbortSignal.timeout(left)})
}
export function retryInterval(result,solo){
 if(result?.reason==='HTTP 429')return 300000
 if(['HTTP 404','HTTP 410','CDN 未授权','上游地址已失效','上游跳转与频道不符'].includes(result?.reason)&&result.failures>=2)
  return 180000
 return probeDelay(result,solo)
}
// Keep slow catalog searches out of the next validation round. Each pass
// still processes all cached outcomes and keeps the other routes for later.
export function backgroundLimit(results,forced){
 if(forced)return Infinity
 const pending=results.filter(r=>r?.pending)
 if(pending.length)return pending.some(r=>Date.now()-r[progress]?.advanced>=24000)?1:0
 if(results.some(r=>r?.ok))return 1
 return 2
}
// Persist only ordering hints. A restart must re-read the actual grants and
// requalify the media, even if a matching route played seconds ago.
const hintPath='private/route-hints.json'
const warmPath='private/warm-state.json'
const routeHash=(id,line)=>createHash('sha256').update(id+' '+fingerprint(line)).digest('hex')
export function preferredOrder(id,lines,hint,now=Date.now()){
 if(!Array.isArray(hint?.routes)||!(hint.at<=now&&hint.at>now-86400000))return lines
 const keys=hint.routes.slice(0,2)
 const rank=new Map(lines.map(line=>{
  const index=keys.indexOf(routeHash(id,line))
  return [line,index<0?2:index]
 }))
 return lines.slice().sort((a,b)=>a.priority-b.priority||rank.get(a)-rank.get(b))
}
const startupOrder=new Map(),warmState=new Map()
export function saveOrder(path=hintPath,now=Date.now()){
 const hints={},warm={}
 for(const [id,pool] of poolsById){
  const ready=pool.ready.filter(s=>s.confirmedAt>now-90000&&Date.parse(s.until)>now)
  if(ready.length){
   hints[id]={at:now,routes:ready.slice(0,2).map(s=>routeHash(id,s))}
   const d=details[id]
   warm[id]=ready.slice(0,2).map((s,i)=>({
    hash:routeHash(id,s),
    ms:i===0?d?.ms||200:250,
    kbps:i===0?d?.kbps||2500:2000,
    format:d?.format||'TS',
    preferred:s.preferred
   }))
  }else if(startupOrder.has(id)&&startupOrder.get(id).at>now-86400000)hints[id]=startupOrder.get(id)
 }
 const tmp=path+'.'+randomUUID()
 fs.writeFileSync(tmp,JSON.stringify(hints),{mode:0o600,flag:'wx'})
 fs.renameSync(tmp,path)
 if(path===hintPath&&Object.keys(warm).length){
  try{
   const wtmp=warmPath+'.'+randomUUID()
   fs.writeFileSync(wtmp,JSON.stringify({at:now,routes:warm}),{mode:0o600,flag:'wx'})
   fs.renameSync(wtmp,warmPath)
  }catch{}
 }
}
function loadOrder(){
 try{
  if(fs.statSync(hintPath).size<=65536){
   const hints=JSON.parse(fs.readFileSync(hintPath,'utf8'))
   for(const id of ids){
    const h=hints[id]
    if(Number.isSafeInteger(h?.at)&&Array.isArray(h.routes)&&h.routes.length<=2&&
       h.routes.every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))startupOrder.set(id,h)
   }
  }
 }catch{} // optional cache
 try{
  if(fs.statSync(warmPath).size<=131072){
   const saved=JSON.parse(fs.readFileSync(warmPath,'utf8'))
   const warmTtl=ECO?7*86400000:300000
   if(Number.isSafeInteger(saved?.at)&&Date.now()-saved.at<warmTtl&&saved.routes&&typeof saved.routes==='object'){
    for(const [id,list] of Object.entries(saved.routes)){
     if(Array.isArray(list)&&list.length&&list.length<=2&&list.every(x=>typeof x?.hash==='string'&&/^[a-f0-9]{64}$/.test(x.hash))){
      warmState.set(id,list)
     }
    }
   }
  }
 }catch{} // optional warm-restart cache
}
// A backup queue must not postpone the next primary check indefinitely.
// Share one queue budget across both workers and all backup hosts.
export function backupWait(primary,force,hasPrimary,deadline,now=Date.now()){
 if(primary||force||!hasPrimary)return 0
 return deadline>now?deadline-now:-1
}
// Spread background checks across providers before trying more aliases
// of the same endpoint. Keep the primary and admission checks first.
export function probeOrder(active,old,cached,health){
 const rank=active.map(s=>{
  const host=new URL(s.url).hostname,r=cached(s)
  const tier=s.url===old?.url?0:r?.ok||r?.pending?1:health.slow(host)?3:2
  return {s,host,tier,at:tier<2?0:r?.checked||0}
 }).sort((a,b)=>a.tier-b.tier||a.at-b.at)
 const seen=new Set()
 for(const row of rank){
  row.duplicate=row.tier>=2&&seen.has(row.host)
  seen.add(row.host)
 }
 return rank.sort((a,b)=>a.tier-b.tier||Number(a.duplicate)-Number(b.duplicate)).map(row=>row.s)
}
async function probe(id,candidates){
 const deadline=Date.now()+9000
 const eligible=preferredOrder(id,candidates.filter(valid),startupOrder.get(id))
 const warmList=warmState.get(id)
 if(warmList&&eligible.length&&!config[id]){
  warmState.delete(id)
  const now=Date.now()
  const restored=[]
  for(const w of warmList){
   const match=eligible.find(s=>routeHash(id,s)===w.hash)
   if(!match)continue
   const key=id+fingerprint(match)
   if(!checks.has(key)){
    checks.set(key,{ok:true,id,key:match.key,ms:w.ms||200,avgMs:w.ms||200,kbps:w.kbps||2500,format:w.format||'TS',preferred:w.preferred,checked:now-22000,streak:3,penalty:0,failures:0,[progress]:{rounds:3,advanced:now,videoSeen:true,sample:'warm',value:'warm',sequenceKnown:false,window:90000}})
   }
   restored.push({...match,confirmedAt:now,preferred:w.preferred})
  }
  if(restored.length){
   config[id]=restored[0]
   poolsById.set(id,{allowed:eligible,ready:restored})
   details[id]={state:'online',count:eligible.length,healthy:restored.length,ms:warmList[0].ms||200,kbps:warmList[0].kbps||2500,format:warmList[0].format||'TS',checked:now,version:randomUUID()}
  }
 }
 const lines=probeWindow(eligible,config[id],s=>checks.get(id+fingerprint(s)))
 const queued=eligible.length-lines.length
 const old=config[id],before=details[id]||{}
 const retained=s=>fingerprint(s)===fingerprint(old)||subCache.has(s.key)&&s.key===old.key&&JSON.stringify(s.origins)===JSON.stringify(old.origins)
 if(old&&(!valid(old)||!lines.some(s=>valid(s)&&retained(s))))delete config[id]
 const active=lines.filter(valid)
 const previous=poolsById.get(id)?.ready||[]
 // A probe window is a scheduling decision, not a revocation. Keep
 // already buffered media readable while the actual grant is unchanged.
 const pool={allowed:eligible,ready:previous.filter(x=>x.confirmedAt>Date.now()-90000&&active.some(a=>fingerprint(a)===fingerprint(x)))}
 poolsById.set(id,pool)
 const force=urgent.delete(id)
 const checked=[]
 if(active.length&&!config[id]&&(old||before.count!==active.length))details[id]={state:'checking',count:active.length}
 const cached=s=>checks.get(id+fingerprint(s))
 let allowance=backgroundLimit(active.map(cached),force)
 const queue=probeOrder(active,old,cached,health)
 const coolingHosts=new Set()
 await Promise.all(Array.from({length:Math.min(2,queue.length)},async()=>{
 while(queue.length&&poolsById.get(id)===pool){
  const s=queue.shift()
  const key=id+fingerprint(s)
  let result=checks.get(key)
  const restricted=['HTTP 429','上游地区限制','上游访问受限','HTTP 401','HTTP 403'].includes(result?.reason)
  const solo=active.length===1||before.healthy===1||before.state==='offline'&&active.every(line=>new URL(line.url).hostname===new URL(s.url).hostname)
  const interval=retryInterval(result,solo)
  if(!result||result.retry||Date.now()-result.checked>=interval||force&&!restricted){
   const primary=old&&fingerprint(old)===fingerprint(s)
   const background=!primary&&!result?.pending&&!result?.ok
   const host=new URL(s.url).hostname
   if(background&&(allowance<=0||!force&&health.slow(host)&&coolingHosts.has(host))){
    checked.push({source:s,result:result||{ok:false,deferred:true,reason:'等待轮检'}})
    continue
   }
   if(background){allowance--;coolingHosts.add(host)}
   const streak=result?.streak||0,penalty=result?.penalty||0
   const last=primary?old:null
   const wait=backupWait(primary,force,old,deadline)
   if(wait<0){
    checked.push({source:s,result:result||{ok:false,deferred:true,reason:'等待轮检'}})
    continue
   }
   const next=await limited(id,pool,s,slow=>{
    const normal=probeBudget(result,active.length>1,last||result?.pending)
    const quick=slow&&!force&&!last&&!result?.pending&&!result?.ok&&(result?.failures||0)%3!==2
    if(result?.pending&&!last)return confirmRoute(s,result,request,normal)
    return recover(s,last||admissionEntry(result),request,quick?Math.min(3500,normal):normal)
   },last||force?true:result?.pending||result?.ok?'confirm':false,
     wait||(active.some(line=>cached(line)?.pending)&&background&&!force?9000:0))
   if(!next){
    checked.push({source:s,result:result||{ok:false,deferred:true,reason:'等待轮检'}})
    continue
   }
   if(poolsById.get(id)!==pool)return
   result={...qualify(next,result),id,key:s.key,checked:Date.now()}
   result.failures=result.ok||result.pending?0:(checks.get(key)?.failures||0)+1
   result.avgMs=result.ok?Math.round((checks.get(key)?.avgMs||result.ms)*0.7+result.ms*0.3):checks.get(key)?.avgMs
   result.streak=result.ok?streak+1:0
   result.penalty=Math.min(6,penalty*0.7+(result.ok||result.pending?0:2))
   checks.set(key,result)
   // Publish the measured progress immediately, even while reserves queue.
   if(primary&&config[id]===old&&result.ok&&valid(old)&&valid(s)){
    old.confirmedAt=result[progress].advanced
   }
   if(result.pending&&!force)allowance=Math.min(allowance,backgroundLimit([result]))
  }
  checked.push({source:s,result})
  // Publish a verified replacement without waiting for unrelated timeouts.
  if(old&&config[id]===old&&checked.some(x=>x.source.url===old.url&&!x.result.ok)){
   const replacement=choose(checked.filter(x=>Date.now()-x.result.checked<=4000))
   if(replacement){
    const r=replacement.result
    config[id]={...replacement.source,confirmedAt:r[progress].advanced,[startup]:r[startup],entry:r[verified],variant:r[selectedVariant],preferred:r.preferred,mediaHost:r[delivery]?.host}
    details[id]={state:'fallback',queued,count:active.length,reason:'已自动切换可用线路',checked:r.checked,version:randomUUID()}
   }
  }
  if(!result.ok&&config[id]&&fingerprint(config[id])===fingerprint(s)){
   delete config[id]
   details[id]={state:'checking',count:active.length,reason:result.reason}
  }
  if(!result.ok)pool.ready=pool.ready.filter(x=>x.url!==s.url)
  if(result.ok&&valid(s)&&!pool.ready.some(x=>x.url===s.url)){
   const line={...s,confirmedAt:result[progress].advanced,[startup]:result[startup],entry:result[verified],variant:result[selectedVariant],preferred:result.preferred}
   pool.ready.push(line)
   if(!config[id]){
    config[id]=line
    details[id]={state:'online',count:active.length,ms:result.ms,checked:result.checked,version:randomUUID()}
   }
  }
 }
 }))
 if(poolsById.get(id)!==pool)return
 checked.sort((a,b)=>active.indexOf(a.source)-active.indexOf(b.source))
 if(old&&!checked.some(x=>x.result.ok&&fingerprint(x.source)===fingerprint(old))){
  for(const x of checked)if(x.result.ok&&Date.now()-x.result.checked>4000){
   const s=x.source
   const fresh=await limited(id,pool,s,()=>measure(s),true)
   if(poolsById.get(id)!==pool)return
   x.result={...qualify(fresh,x.result),id,key:s.key,checked:Date.now()}
   x.result.streak=x.result.ok?1:0
   checks.set(id+fingerprint(s),x.result)
  }
 }
 // A deferred backup may have missed several queue windows. Never
 // displace a working primary with expired progress from a cached check.
 const cutoff=Date.now()-90000
 for(const x of checked)if(x.result.ok&&x.result[progress].advanced<=cutoff){
  x.result={ok:false,deferred:true,reason:'等待复检'}
 }
 const best=stableChoice(checked,old,force)
 const healthy=checked.filter(x=>x.result.ok&&valid(x.source))
  .sort((a,b)=>Number(b===best)-Number(a===best)||a.source.priority-b.source.priority||routeCost(a.result)-routeCost(b.result))
 pool.ready=uniqueRoutes(healthy)
  .map(x=>({...x.source,confirmedAt:x.result[progress].advanced,[startup]:x.result[startup],entry:x.result[verified],variant:x.result[selectedVariant],preferred:x.result.preferred,mediaHost:x.result[delivery]?.host}))
 const row={queued,entryHosts:new Set(eligible.map(s=>new URL(s.url).hostname)).size,state:candidates.length?'expired':'empty',count:active.length,checked:Math.max(0,...checked.map(x=>x.result.checked||0))||undefined}
 if(best){
  const {source,result}=best
  const primaryError=checked.find(x=>!x.result.ok&&x.source.priority<source.priority)
  Object.assign(row,{state:primaryError?'fallback':'online',ms:result.ms,kbps:result.kbps,reason:primaryError?.result.reason||result.repair,
   version:!force&&config[id]&&fingerprint(config[id])===fingerprint(source)?details[id]?.version||randomUUID():randomUUID()})
  const reserveEdge=recentEdge(old,source,result[verified])
  config[id]={...source,confirmedAt:result[progress].advanced,[startup]:result[startup],entry:result[verified],variant:result[selectedVariant],preferred:result.preferred,mediaHost:result[delivery]?.host,reserveEdge}
  if(reserveEdge)row.recentEdge=true
 }else if(active.length){
  if(active.some(s=>s.key==='directory'))expedite()
  const verifying=checked.find(x=>x.result.pending)
  row.state=verifying?'checking':'offline'
  const failure=(verifying||checked.find(x=>x.result.needed)||checked.find(x=>!x.result.deferred)||checked[0]).result
  row.deferred=checked.filter(x=>x.result.deferred).length
  row.timeouts=checked.filter(x=>x.result.reason==='连接超时').length
  row.needsGrant=checked.filter(x=>x.result.needed).length
  pool.restricted=checked.every(x=>['上游地区限制','上游访问受限','HTTP 401','HTTP 403'].includes(x.result.reason))
  row.reason=failure.reason
  if(failure.reason==='连接超时'&&failure.stage)row.reason=failure.stage+'连接超时'
  // Keep a working URL while its provider rotates to an invalid replacement.
  const replacement=active.find(s=>old&&s.key===old.key&&s.url!==old.url&&s.key&&!s.own&&s.key!=='import'&&s.key!=='local'&&subCache.has(s.key))
  if(replacement&&valid(old)&&old.confirmedAt>Date.now()-90000&&JSON.stringify(replacement.origins)===JSON.stringify(old.origins)&&(await limited(id,pool,old,()=>measure(old)))?.ok){
   if(poolsById.get(id)!==pool)return
   old.until=new Date(Math.min(Date.parse(old.until),Date.parse(replacement.until))).toISOString()
   config[id]=old
   row.state='fallback';row.version=before.version;row.reason='新地址异常，沿用旧源'
  }else if(poolsById.get(id)!==pool)return
  else delete config[id]
 }else delete config[id]
 if(best&&old&&fingerprint(best.source)!==fingerprint(old)){row.state='fallback';row.reason='已自动切换可用线路'}
 row.healthy=pool.ready.length
 row.duplicates=healthy.length-row.healthy
 row.mediaHosts=new Set(pool.ready.map(x=>x.mediaHost||new URL(x.url).hostname)).size
 if(best)row.format=best.result.format
 if(row.healthy===1&&active.some(s=>s.key==='directory'))expedite()
 if(checked.length>1)row.lines=checked.map(({result},i)=>'线路 '+(i+1)+' '+(result.ok?result.repair||'可达':(result.stage||'')+result.reason))
 if((before.state||'empty')!==row.state||before.version!==row.version)console.log(new Date().toISOString(),id,row.state,row.reason||'')
 details[id]=row
}
const refreshing=new Map()
function subscription(s){
 const stamp=JSON.stringify(s),prev=subCache.get(s.key)
 const existing=prev?.stamp===stamp?prev:null
 if((!existing||Date.now()-existing.checked>=30000)&&refreshing.get(s.key)?.stamp!==stamp){
  const job={stamp}
  refreshing.set(s.key,job)
  refreshSubscription(s,existing,stamp).then(record=>{
   if(refreshing.get(s.key)===job)subCache.set(s.key,record)
  }).catch(()=>{localError=true}).finally(()=>{
   if(refreshing.get(s.key)===job)refreshing.delete(s.key)
  })
 }
 return existing||{data:{},checked:0,pending:true}
}
async function refreshSubscription(s,prev,stamp){
 let data={},error
 try{
  if(new URL(s.url).protocol!=='https:'||!Array.isArray(s.origins))throw Error()
  const raw=await readText(await request(s.url,{signal:AbortSignal.timeout(8000)}))
  try{
   const parsed=parse(raw,s.until,s.origins,true)
   if(parsed.skipped.length&&!Object.keys(parsed.out).length)throw Error()
   data=parsed.out
  }catch{throw Error('list')}
  for(const entry of Object.values(data).flatMap(x=>[x,...(x.alternates||[])])){
   entry.until=new Date(Math.min(Date.parse(entry.until),Date.parse(s.until))).toISOString()
   Object.assign(entry,{fromList:true,origins:s.origins,priority:s.priority,key:s.key})
  }
 }catch(e){
  error=reason(e)
  if(prev?.stamp===stamp)data=prev.data
 }
 const record={stamp,data,reason:error,checked:Date.now()}
 return record
}
let nextRepair=0
export function retryOffline(){
 const now=Date.now()
 if(nextRepair>now)return false
 nextRepair=now+60000
 for(const result of checks.values()){
  if(details[result.id]?.state!=='offline'||result.ok||result.pending)continue
  if(['上游地区限制','上游访问受限','HTTP 401','HTTP 403','HTTP 429'].includes(result.reason))continue
  result.retry=true
 }
 expedite()
 return true
}
const catalogHttpCache=new Map()
export async function poll(){
 if(busy)return
 if(ECO&&Date.now()-lastActivity>IDLE_SLEEP_MS&&Object.keys(config).length){
  if(!sleeping){sleeping=true;try{saveOrder()}catch{};console.log('monitor idle sleep (0 traffic)')}
  return
 }
 busy=true
 try{
  discover(async(url,signal,limit)=>{
   const cached=catalogHttpCache.get(url)
   const headers={}
   if(cached?.etag)headers['If-None-Match']=cached.etag
   if(cached?.modified)headers['If-Modified-Since']=cached.modified
   const response=await fetch(url,{signal,headers,redirect:'error'})
   if(response.status===304&&cached)return cached.body
   if(!response.ok)throw Error('catalog')
   const body=await readText(response,limit)
   const etag=response.headers?.get?.('etag')
   const modified=response.headers?.get?.('last-modified')
   if(etag||modified){
    catalogHttpCache.set(url,{etag,modified,body})
    if(catalogHttpCache.size>24)catalogHttpCache.delete(catalogHttpCache.keys().next().value)
   }
   return body
  })
  localError=false
  function read(fn,fallback){try{return fn()}catch{localError=true;return fallback}}
  const rows=read(entries,[])
  if(fs.existsSync('subscription.json')){
   const old=read(()=>JSON.parse(fs.readFileSync('subscription.json','utf8')),null)
   if(old)rows.push({...old,id:'subscription',priority:1,key:'subscription'})
  }
  const subscriptions=rows.filter(s=>s.id==='subscription'&&valid(s))
  for(const k of subCache.keys())if(!subscriptions.some(s=>s.key===k))subCache.delete(k)
  for(const k of refreshing.keys())if(!subscriptions.some(s=>s.key===k))refreshing.delete(k)
  const lists=subscriptions.map(subscription)
  sync=!lists.length?'off':lists.some(l=>l.reason)?'error':lists.some(l=>l.pending)?'pending':'ok'
  if(sync==='ok')syncedAt=Math.max(...lists.map(l=>l.checked))
  if(sync==='off')syncedAt=0
  const pools=Object.fromEntries(ids.map(id=>[id,[]]))
  function add(map,priority,key){
   for(const [id,line] of Object.entries(map)){
    if(!pools[id])continue
    const {alternates=[],...head}=line
    for(const item of [head,...alternates])pools[id].push({priority,key,...item,channelId:id})
   }
  }
  add(feeds(ownOrigin),0,'local-feed')
  add(read(local,{}),1,'local')
  for(const s of rows)if(s.id!=='subscription')add({[s.id]:s},s.priority,s.key)
  for(const l of lists)add(l.data,1,'subscription')
  add(read(automatic,{}),3,'import')
  const found=candidates(),rule=read(providers,{})
  const matched=matchProviders(found,rule,Date.now(),Infinity)
  const extra=stationCandidates(rule)
  const expanded=matchProviders(extra,rule,Date.now(),6)
  const verified=id=>{
   if(!published(id))return false
   const head=expanded[id]
   return [head,...head.alternates||[]].some(s=>fingerprint({...s,key:'directory'})===fingerprint(config[id]))
  }
  const failed=id=>details[id]?.state==='offline'&&!details[id].deferred
  const workingHosts=new Set(ids.filter(id=>published(id)).map(id=>new URL(config[id].url).hostname))
  const stage=stageStations(extra,expanded,verified,Date.now(),failed,workingHosts)
  stats.expansion=stage.counts
  for(const id of stage.dropped){
   poolsById.delete(id);running.delete(id);delete config[id];delete details[id];urgent.delete(id)
  }
  for(const id of [...stage.pending,...additions.map(c=>c[0])]){
   pools[id]??=[]
   if(expanded[id])matched[id]=expanded[id]
  }
  const scanning=[...ids,...stage.pending]
  add(matched,3,'directory')
  stats.approved+=stats.pending.filter(id=>matched[id]).length
  stats.pending=stats.pending.filter(id=>!matched[id])
  stats.autoMatched=Object.keys(matched).length
  stats.discoveredLines=found.length
  stats.authorizedLines=Object.values(matched).reduce((total,s)=>total+1+(s.alternates?.length||0),0)
  // Missing channels should request fresh catalog data even with zero routes.
  if(rule.directories?.length&&valid(rule)&&ids.some(id=>!pools[id].length))expedite()
  for(const id of scanning){
   const unique=new Map()
   for(const line of pools[id].sort((x,y)=>x.priority-y.priority)){
    if(!unique.has(line.url)||!valid(unique.get(line.url)))unique.set(line.url,line)
   }
   pools[id]=[...unique.values()]
  }
  const priority=id=>urgent.has(id)?0:config[id]?1:!details[id]?.count?2:3
  const queue=[...ids].sort((a,b)=>priority(a)-priority(b)).concat(stage.pending),keep=new Set()
  for(const id of queue){
   const lines=pools[id]
   for(const s of lines)if(valid(s))keep.add(id+fingerprint(s))
   const stamp=JSON.stringify(lines.map(s=>[fingerprint(s),s.until,s.priority,valid(s)]))
   const underway=running.get(id)
   if(underway?.stamp===stamp&&(!urgent.has(id)||underway.forced))continue
   const job={stamp,forced:urgent.has(id)}
   running.set(id,job)
   probe(id,lines).catch(()=>{localError=true}).finally(()=>{
    if(running.get(id)===job)running.delete(id)
   })
  }
  for(const key of checks.keys())if(!keep.has(key))checks.delete(key)
 }catch{localError=true}
 finally{busy=false}
}
export function startMonitor(origin,publicChannel=()=>false){
 startedAt=Date.now()
 isPublic=publicChannel
 ownOrigin=origin
 restoreStations()
 loadCatalogCache()
 loadOrder()
 setTimeout(()=>{try{saveOrder()}catch{}},15000).unref()
 setInterval(()=>{
  try{saveOrder()}catch(e){console.warn('线路顺序缓存更新失败',e.code)}
 },60000).unref()
 poll()
 setInterval(poll,3000).unref()
}
