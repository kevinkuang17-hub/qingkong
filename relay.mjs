import {synchronized,startup,videoPTS} from './media.mjs'
import {variants,corresponding,ladder,master,rendition,release} from './quality.mjs'
import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {stationPlaylist,request,checkTarget,readText} from './network.mjs'
import {channels,groupOf} from './directory.mjs'

const translateAll=process.env.TV_AUTO_CAPTIONS_ALL==='1'
export const supportsCaptions=id=>translateAll||groupOf.get(id)===5
const audioSubs=new Map()
const sessions=new Map(),parts=new Map(),cool=new Map()
const MAX_WINDOWS=Math.max(2,Math.min(24,Number(process.env.TV_MAX_WINDOWS)||8))
const MB=1024*1024
let translating=Promise.resolve(),queued=0
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function stamp(seconds){return new Date(seconds*1000).toISOString().slice(11,23)}
const cleanCue=text=>String(text).replace(/[<>\r\n]/g,' ').trim()
function cuePages(text,limit=26){
 const lines=[]
 let line='',units=0
 for(const word of text.match(/[A-Za-z0-9@._-]{1,22}|./gu)||[]){
  const width=/^[\x00-\x7f]+$/.test(word)?word.length*0.62:1
  if(units+width>limit){lines.push(line.trim());line='';units=0}
  line+=word;units+=width
 }
 if(line.trim())lines.push(line.trim())
 const pages=[]
 while(lines.length)pages.push(lines.splice(0,2).join('\n'))
 return pages
}
export function vtt(data,duration){
 let out='WEBVTT\n'
 if(!Number.isInteger(data?.pts)||!Array.isArray(data.cues))return out+'\n'
 out+='X-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:'+data.pts+'\n\n'
 const ticker=cleanCue(data.ticker||''),cues=[]
 function add(a,b,text,position){
  if(!(a>=0&&b>a&&a<duration))return
  const pages=cuePages(text,position===' line:73%'?21:26)
  const step=(Math.min(b,duration)-a)/pages.length
  pages.forEach((page,i)=>{
   if(position===' line:73%')page='新闻条 · '+page.replace(/^[·\s]+/,'')
   cues.push({start:a+i*step,end:a+(i+1)*step,page,position})
  })
 }
 if(ticker)add(0,duration,ticker,' line:73%')
 for(const [a,b,text] of data.cues)add(a,b,cleanCue(text),ticker?' line:54%':'')
 for(const c of cues.sort((a,b)=>a.start-b.start)){
  out+=stamp(c.start)+' --> '+stamp(c.end)+c.position+'\n'+c.page+'\n\n'
 }
 return out
}
const translationState=new Map()
export function captionStatus(id){
 if(!supportsCaptions(id))return
 if(!fs.existsSync('private/captions.enabled'))return 'off'
 const state=translationState.get(id)
 return state&&Date.now()-state.at<45000?state.value:'waiting'
}
function caption(part){
 const state=value=>translationState.set(part.id,{at:Date.now(),value})
 if(queued>=8){state('busy');return Promise.resolve('WEBVTT\n\n')}
 queued++
 const task=translating.then(async()=>{
  if(!parts.has(part.key))return 'WEBVTT\n\n'
  const url=process.env.TV_CAPTION_URL||'http://captions:8765/translate'
  const res=await fetch(url,{method:'POST',headers:{'X-TV-Channel':part.id},body:part.data,redirect:'error',signal:AbortSignal.timeout(12000)})
  if(!res.ok)throw Error()
  const data=await res.json()
  data.pts??=videoPTS(part.data)
  data.cues??=[]
  state(data.ocrError?'ocrError':data.ticker?'ticker':data.cues.length?'speech':'silent')
  return vtt(data,part.duration)
 }).catch(()=>{state('error');return 'WEBVTT\n\n'}).finally(()=>queued--)
 translating=task
 return task
}
function fingerprint(s){return JSON.stringify([s.url,s.origins,s.rotation,s.autoEdge,...(s.channelEdge?[s.channelEdge]:[]),...(s.anyEdge?[s.anyEdge]:[]),s.key,s.own])}
function allowed(pool,key){
 return pool?.allowed.some(s=>Date.parse(s.until)>Date.now()&&fingerprint(s)===key)
}
export function parseMedia(body,base){
 if(!body.startsWith('#EXTM3U')||/#EXT-X-(KEY|MAP|ENDLIST|BYTERANGE|PART|GAP|SKIP|I-FRAMES-ONLY|STREAM-INF)/.test(body))throw Error('unsupported')
 const sequence=Number(body.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/)?.[1])
 if(!Number.isSafeInteger(sequence))throw Error('sequence')
 const list=[]
 let duration,disc=false,date
 for(const line of body.split(/\r?\n/).map(x=>x.trim())){
  if(line==='#EXT-X-DISCONTINUITY')disc=true
  else if(line.startsWith('#EXTINF:'))duration=parseFloat(line.slice(8))
  else if(line.startsWith('#EXT-X-PROGRAM-DATE-TIME:'))date=Date.parse(line.slice(25))
  else if(line&&!line.startsWith('#')){
   if(!(duration>0&&duration<=16))throw Error('duration')
   list.push({url:new URL(line,base),duration,disc,seq:sequence+list.length,date})
   if(Number.isFinite(date))date+=duration*1000
   disc=false;duration=0
  }
 }
 if(!list.length)throw Error('empty')
 return list
}
async function pull(s,signal,send){
 const original=s
 let url=new URL(s.url),native=[],baseLevel
 if(s.entry?.expires>Date.now()){
  url=new URL(s.entry.url)
  s={...s,edge:s.entry.edge}
 }
 for(let depth=0;depth<3;depth++){
  checkTarget(s,url)
  let res,body
  async function fetchList(budget){
   const response=await send(url,{source:s,own:s.own,signal:budget})
   if(!response.ok)throw Error('upstream')
   const text=(await readText(response)).trim()
   if(/not available in your (area|region|country)|地区限制|区域限制/i.test(text))throw Error('region')
   if(!text.startsWith('#EXTM3U')||!/#EXT(?:INF|-X-STREAM-INF):/.test(text))throw Error('format')
   res=response
   body=text
  }
  try{
   await fetchList(baseLevel&&native.length>1?AbortSignal.any([signal,AbortSignal.timeout(3000)]):signal)
  }
  catch(error){
   if(signal.aborted||['region','HTTP 451','HTTP 403','HTTP 401','blocked','cdn','downgrade'].includes(error.message))throw error
   if(!depth&&url.href!==original.url){
    s=original
    url=new URL(s.url)
    checkTarget(s,url)
    await fetchList(signal)
   }else if(baseLevel&&native.length>1){
    native=native.filter(x=>x!==baseLevel)
    baseLevel=native.find(x=>x.height===baseLevel.height&&x.avc===baseLevel.avc)||native.find(x=>x.height<=1080)||native[0]
    url=baseLevel.url
    await fetchList(signal)
   }else throw error
  }
  if(res.edge)s={...s,edge:res.edge}
  const base=new URL(res.url||url)
  if(!body.includes('#EXT-X-STREAM-INF:'))return {list:parseMedia(body,base),source:s,native,baseLevel}
  s=stationPlaylist(s,base,body)
  native=variants(body,base,s,true)
  // Single-rendition masters often provide only bandwidth, no resolution.
  if(!native.length&&!body.includes('AUDIO=')&&!body.includes('URI=')){
   const refs=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
   if(refs.length===1){url=checkTarget(s,new URL(refs[0],base));continue}
  }
  if(!native.length)throw Error('external audio')
  baseLevel=native.find(x=>x.url.href===s.variant)||native.find(x=>x.height===s.preferred)||native.find(x=>x.height<=1080)||native[0]
  url=baseLevel.url
 }
 throw Error('master')
}
async function download(item,source,signal,send){
 checkTarget(source,item.url)
 const response=await send(item.url,{source,own:source.own,signal})
 if(!response.ok)throw Error('segment')
 const chunks=[]
 let n=0
 for await(const chunk of response.body){
  n+=chunk.length
  if(n>10*MB)throw Error('oversize')
  chunks.push(chunk)
 }
 const bytes=Buffer.concat(chunks)
 if(bytes[0]!==71||bytes[188]!==71||bytes[376]!==71||n%188)throw Error('not TS')
 return bytes
}
function sizeOf(rows){return rows.reduce((n,x)=>n+x.data.length,0)}
const end=x=>x.date+x.duration*1000
const mark=data=>createHash('sha256').update(data).digest('base64url')
// Prefer a real program clock. When absent, require two distinct matching
// segments so a repeated still frame cannot be mistaken for synchronization.
export function align(history,standby){
 const last=history.at(-1)
 if(!last||!standby.length)return []
 if(Number.isFinite(last.date)&&standby.every(x=>Number.isFinite(x.date))){
  const edge=end(last)
  const start=standby.findIndex(x=>end(x)>edge+Math.min(500,x.duration*100))
  if(start<0)return []
  return standby.slice(start)
 }
 for(let i=history.length-1;i>0;i--){
  const a=history[i],b=history[i-1]
  if(!a.hash||!b.hash||a.hash===b.hash)continue
  const match=standby.findIndex((x,j)=>j&&x.hash===a.hash&&standby[j-1].hash===b.hash)
  if(match>=0)return standby.slice(match+history.length-i)
 }
 const seen=new Set(history.map(x=>x.hash).filter(Boolean))
 if(seen.size>1){
  const fresh=standby.filter(x=>!x.hash||!seen.has(x.hash))
  return fresh.length?fresh.slice(-1):[]
 }
 return standby.slice(-1)
}
// Estimate how much of the media duration is spent fetching a complete
// segment. A small probe or a prefetched standby would distort this signal.
export function pace(previous,ratio){
 const cost=previous?previous.cost*0.65+ratio*0.35:ratio
 const slow=ratio>=0.75?(previous?.slow||0)+1:0
 const fast=ratio<=0.4?(previous?.fast||0)+1:0
 const stressed=slow>=2||!!previous?.stressed&&fast<4
 return {cost,slow,fast,stressed}
}
export class Window {
 constructor(id,translate=false){
  this.id=id;this.translate=translate;this.next=0;this.skipped=0
  this.failures=new Map();this.spare=[];this.rows=[];this.touched=Date.now();this.target=0;this.updated=0
 }
 clear(){
  for(const row of this.rows){release(row);parts.delete(row.key)}
  this.rows=[];this.spare=[];clearInterval(this.timer)
 }
 async warm(source,send=request){
  const key=fingerprint(source)
  this.warming??=new Map()
  if(this.warming.has(key))return this.warming.get(key)
  const background=!this.warming.size
  const signal=AbortSignal.timeout(6000)
  const work=(async()=>{
   const {list,source:scoped,native,baseLevel}=await pull(source,signal,send)
   // Drop stale segments if an encoder reuses a sequence for a new file.
   const cached=this.spare.filter(x=>x.origin===key&&Date.now()-x.at<65000&&x.seq<=list.at(-1).seq&&
    !list.some(y=>y.seq===x.seq&&(x.url.pathname!==y.url.pathname||
     Number.isFinite(y.date)&&Number.isFinite(x.date)&&Math.abs(y.date-x.date)>500)))
   const last=this.rows.at(-1)
   const start=Number.isFinite(last?.date)?list.findIndex(x=>end(x)>end(last)+400):-1
   const window=start>=0?list.slice(start,start+4):list.slice(-3)
   const todo=window.filter(x=>!cached.some(y=>y.seq===x.seq&&y.url.pathname===x.url.pathname))
   const pending=await Promise.allSettled(todo.map(async x=>{
    const data=await download(x,scoped,signal,send)
    return {...x,data,native,baseLevel,scoped,hash:mark(data),origin:key,at:Date.now()}
   }))
   // A missing live tail is common. Only retain contiguous playable
   // segments. Authorization, policy and format errors fail the entire warmup.
   const loaded=[]
   for(const result of pending){
    if(result.status==='fulfilled')loaded.push(result.value)
    else if(!/^HTTP (404|410|500|502|503|504)$/.test(result.reason.message)){
     this.spare=this.spare.filter(x=>x.origin!==key)
     throw result.reason
    }
   }
   const reserve=[...cached,...loaded].sort((a,b)=>a.seq-b.seq)
   if(!reserve.length)throw pending[0]?.reason||Error('empty')
   for(let i=reserve.length-1;i>0;i--){
    if(reserve[i].seq!==reserve[i-1].seq+1){reserve.splice(0,i);break}
   }
   while(reserve.length&&(reserve.length>16||sizeOf(reserve)+sizeOf(this.ahead||[])>32*MB))reserve.shift()
   if(background&&this.rows.at(-1)?.origin===last?.origin)this.spare=reserve
   return reserve
  })().catch(error=>{
   if(['HTTP 401','HTTP 403','HTTP 451','region','blocked','cdn','downgrade','mismatch'].includes(error.message)){
    this.spare=this.spare.filter(x=>x.origin!==key)
    this.ahead=this.ahead?.filter(x=>x.origin!==key)
   }
   throw error
  }).finally(()=>this.warming.delete(key))
  this.warming.set(key,work)
  return work
 }
 async batch(source,send=request){
  const hint=source[startup]
  if(!this.rows.length&&hint?.expires>Date.now()&&Date.parse(source.until)>Date.now()){
   try{
    const scoped=hint.edge?{...source,edge:hint.edge}:source
    const base=checkTarget(scoped,new URL(hint.base))
    const list=parseMedia(hint.body,base)
    if(list.length>=3)return await this.collect(source,send,{list,source:scoped,native:[]})
   }catch(e){
    if(['HTTP 401','HTTP 403','HTTP 451','region','blocked','cdn','downgrade'].includes(e.message))throw e
    // A rolling origin may already have discarded the oldest cached segment.
    if(!/^HTTP (404|410)$/.test(e.message))throw e
   }
  }
  return this.collect(source,send)
 }
 async collect(source,send,initial){
  const key=fingerprint(source)
  const last=this.rows.at(-1)
  const signal=AbortSignal.timeout(last?6500:9500)
  if(last&&last.origin!==key){
   const maxAge=Number.isFinite(last.date)?65000:12000
   const select=()=>align(this.rows,this.spare.filter(x=>x.origin===key&&Date.now()-x.at<maxAge))
   let next=select()
   if(!next.length)next=align(this.rows,await this.warm(source,send))
   if(!next.length)throw Error('behind')
   if(next.some(x=>Math.round(x.duration)>this.target))throw Error('long segment')
   return next.slice(0,3)
  }
  if(last&&this.ahead?.[0]?.origin===key&&this.ahead[0].seq===last.seq+1){
   return this.ahead.slice(0,3)
  }
  const {list,source:scoped,native,baseLevel}=initial||await pull(source,signal,send)
  let add=list.slice(-3)
  if(last){
   add=list.filter(x=>x.seq>last.seq).slice(0,4)
   if(!add.length&&Number.isFinite(last.date)&&list.every(x=>Number.isFinite(x.date))){
    // An encoder restart may reset sequence numbers. Require a newer clock.
    add=list.filter(x=>x.date>=end(last)-150).slice(0,4)
    if(add.length)add[0].disc=true
   }
   if(!add.length&&Date.now()-this.updated>Math.max(6000,1.6*this.target*1000))throw Error('stalled')
  }else{
   // Start sufficiently far behind live for a short outage, without waiting
   // for a buffer to fill in real time.
   let seconds=0,count=0
   for(const part of list.slice(this.single?-9:-6).reverse()){
    seconds+=part.duration;count++
    if(seconds>=(this.single?36:24))break
   }
   add=list.slice(-Math.max(3,count))
  }
  if(add.some(x=>this.target&&Math.round(x.duration)>this.target))throw Error('long segment')
  for(const x of add)checkTarget(scoped,x.url)
  const fetchRow=async x=>{
   const started=performance.now()
   const row={...x,native,baseLevel,scoped,origin:key}
   try{row.data=await download(x,scoped,signal,send)}
   catch(error){
    const others=native.filter(l=>l!==baseLevel&&l.avc===baseLevel?.avc)
    const alternate=others.find(l=>l.height===baseLevel.height)||others[0]
    if(!alternate||signal.aborted||['HTTP 451','HTTP 403','HTTP 401','blocked','cdn','downgrade'].includes(error.message))throw error
    row.data=await loadNative(row,alternate,send)
    row.baseLevel=alternate
   }
   const ratio=(performance.now()-started)/(1000*x.duration)
   return {...row,hash:mark(row.data),ratio}
  }
  if(!last&&add.length>3){
   // Prioritize the first 3 playable segments so reserve fetches never
   // compete for startup bandwidth, then backfill the reserve in background.
   const headTasks=add.slice(0,3).map(fetchRow)
   const head=await Promise.allSettled(headTasks)
   const tailTasks=add.slice(3).map(fetchRow)
   const full=Promise.allSettled([...headTasks,...tailTasks])
   if(head.every(x=>x.status==='fulfilled')){
    const ready=await Promise.race([full,wait(60)])
    if(!ready){
     const first=head.map(x=>x.value)
     first.reserve=full
     first.target=Math.max(...add.map(x=>Math.ceil(x.duration)))
     return first
    }
   }
   const loaded=await full
   const batch=[]
   for(const r of loaded){
    if(r.status==='fulfilled')batch.push(r.value)
    else if(batch.length)break
    else if(loaded.at(-1)===r||!/^HTTP (404|410)$/.test(r.reason.message))throw r.reason
   }
   return batch
  }
  const tasks=add.map(fetchRow)
  const full=Promise.allSettled(tasks)
  const loaded=await full
  // Never lose a whole batch because the newest segment is not ready yet.
  const batch=[]
  for(const r of loaded){
   if(r.status==='fulfilled')batch.push(r.value)
   else if(batch.length)break
   else if(loaded.at(-1)===r||!/^HTTP (404|410)$/.test(r.reason.message))throw r.reason
   else if(last&&this.missing!==last.number){
    // Retry a missing segment on the next poll before accepting a real gap.
    this.missing=last.number
    throw r.reason
   }
  }
  return batch
 }
 append(batch){
  if(!batch.length)return
  if(!this.target)this.target=Math.max(4,batch.target||0,...batch.map(x=>Math.ceil(x.duration)))
  // On long single-source playlists hold back up to 15s of real media.
  // Publish on a clock even when origin requests stall. Never replay old rows.
  const now=Date.now()
  this.missing=undefined
  if(!this.rows.length&&this.single){
   let hold=0
   for(const row of batch.slice(3).reverse()){
    if(hold+row.duration>15)break
    hold+=row.duration
   }
   this.hold=hold*1000
  }
  let due=now+(this.hold||0)
  if(this.rows.length){
   // Once the reserve drains, do not wait to rebuild it at the viewer's expense.
   const tail=this.rows.at(-1)
   const span=batch.reduce((n,x)=>n+x.duration*1000,0)
   due=Math.max(tail.due,Math.min(due,tail.due+span))
  }
  for(const x of batch.slice().reverse()){
   x.due=due
   due-=x.duration*1000
  }
  for(const x of batch){
   const last=this.rows.at(-1)
   const disc=!!last&&(x.disc||x.origin!==last.origin||x.seq!==last.seq+1)
   const row={...x,disc,key:randomUUID(),number:this.next++,id:this.id}
   this.rows.push(row);parts.set(row.key,row)
   if(this.translate)row.sub=caption(row)
   while(this.rows.length>(this.hold?14:9)||sizeOf(this.rows)>40*MB){
    const removed=this.rows.shift()
    if(removed.disc)this.skipped++
    release(removed);parts.delete(removed.key)
   }
  }
  this.updated=Date.now()
 }
 published(now=Date.now()){
  const firstPending=this.rows.findIndex(row=>row.due>now)
  // Under memory pressure prioritize a playable window over holding back.
  const count=firstPending<0?this.rows.length:Math.max(3,firstPending)
  this.visible=Math.max(this.visible||0,this.rows[Math.min(count,this.rows.length)-1]?.number||0)
  return this.rows.filter(row=>row.number<=this.visible).slice(-6)
 }
 manifest(sub=false,height=0){
  const rows=this.published()
  const skipped=this.skipped+this.rows.slice(0,this.rows.indexOf(rows[0])).filter(x=>x.disc).length
  const lines=['#EXTM3U','#EXT-X-VERSION:6','#EXT-X-TARGETDURATION:'+this.target,
   '#EXT-X-MEDIA-SEQUENCE:'+rows[0].number,'#EXT-X-DISCONTINUITY-SEQUENCE:'+skipped]
  const seconds=rows.reduce((n,x)=>n+x.duration,0)
  if(seconds>0)lines.push('#EXT-X-START:TIME-OFFSET=-'+Math.min(15,Math.max(6,seconds-2)).toFixed(3))
  for(const row of rows){
   if(row.disc)lines.push('#EXT-X-DISCONTINUITY')
   lines.push('#EXTINF:'+row.duration.toFixed(3)+',','/buffer/'+row.key+(sub?'.vtt':(height?'/'+height:'')+'.ts'))
  }
  return lines.join('\n')+'\n'
 }
 async update(sources,valid,send=request){
  if(this.loading)return this.loading
  if(Date.now()-this.lastCheck<900)return
  this.loading=(async()=>{
   const current=this.rows.at(-1)?.origin
   const order=[...sources].sort((a,b)=>Number(fingerprint(b)===current)-Number(fingerprint(a)===current))
   const primary=order[0]
   const host=line=>line.mediaHost||new URL(line.url).hostname
   function diversity(line){return host(line)===host(primary)?1:0}
   const rank=line=>Number(this.failures.get(fingerprint(line))>Date.now())*10+diversity(line)
   const standbys=order.slice(1).sort((a,b)=>rank(a)-rank(b))
   const backup=standbys[0]
   if(!primary)throw Error('offline')
   this.single=!backup
   if(backup&&Date.now()-(this.lastWarm||0)>=Math.max(1500,this.target*350)){
    this.lastWarm=Date.now()
    this.warm(backup,send).catch(()=>{})
   }
   const attempt=async source=>{
    try{
     const result=await this.batch(source,send)
     if(result.length)this.failures.delete(fingerprint(source))
     return result
    }catch(error){
     this.failures.set(fingerprint(source),Date.now()+20000)
     throw error
    }
   }
   const first=attempt(primary)
   let batch
   if(backup){
    // Hedge a slow request, but give the active feed preference.
    const other=Promise.race([wait(!this.rows.length?200:this.rows.length<3||this.pace?.stressed?350:900),first.catch(()=>null)]).then(async completed=>{
     if(completed)return completed
     // A stalled standby must not consume the entire playback reserve.
     // Stagger requests, give aligned segments priority and stop scheduling
     // further probes once the primary succeeds or a replacement wins.
     const last=this.rows.at(-1)
     let done=false,best,score=Infinity
     first.then(()=>{done=true},()=>{})
     const probes=standbys.slice(0,3).map(async(alternative,index)=>{
      if(index)await wait(index*650)
      if(done)throw Error('settled')
      const result=await attempt(alternative)
      if(!result.length)throw Error('empty')
      const gap=Math.abs(result[0].date-end(last||{}))
      if(gap<500||!current){done=true;return result}
      if(gap<score){score=gap;best=result}
      else best??=result
      // Allow a competing clock-aligned feed a short opportunity to win.
      if(standbys.length>1)await wait(850)
      return first.catch(()=>{done=true;return best})
     })
     return Promise.any(probes)
    })
    batch=await Promise.any([first,other])
   }else{
    try{batch=await first}
    catch(error){
     const edge=primary.reserveEdge
     if(!edge||edge.expires<=Date.now()||Date.parse(primary.until)<=Date.now()||
        ['region','HTTP 451','HTTP 401','HTTP 403','blocked','cdn','downgrade'].includes(error.message))throw error
     const alternate={...primary,entry:edge}
     batch=await attempt(alternate)
     if(batch.length)this.edgeRecoveredAt=Date.now()
    }
   }
   if(!valid(batch))throw Error('revoked')
   if(batch.length&&current!==batch[0].origin)this.pace=undefined
   if(batch.length===1&&Number.isFinite(batch[0].ratio))this.pace=pace(this.pace,batch[0].ratio)
   if(batch.length&&current&&current!==batch[0].origin){
    this.ahead=this.spare.filter(x=>x.origin===batch[0].origin&&x.seq>batch.at(-1).seq)
    this.spare=[]
    this.lastWarm=0
    this.switchedAt=Date.now()
    this.switchCount=(this.switchCount||0)+1
    this.jump=Number.isFinite(batch[0].date)&&Number.isFinite(this.rows.at(-1).date)?Math.round(batch[0].date-end(this.rows.at(-1))):null
   }
   if(batch.length&&this.ahead?.length)this.ahead=this.ahead.filter(x=>x.origin===batch[0].origin&&x.seq>batch.at(-1).seq)
   this.append(batch)
   if(batch.reserve){
    const tail=this.rows.at(-1)
    batch.reserve.then(results=>{
     if(this.rows.at(-1)!==tail)return
     const extra=[]
     for(const r of results.slice(3)){
      if(r.status!=='fulfilled')break
      extra.push(r.value)
     }
     if(!extra.length||!valid(extra))return
     if(this.single){
      let hold=0
      for(const x of extra.slice().reverse()){
       if(hold+x.duration>15)break
       hold+=x.duration
      }
      this.hold=hold*1000
     }
     this.append(extra)
    }).catch(()=>{})
   }
   this.lastCheck=Date.now()
  })().finally(()=>{this.loading=null})
  return this.loading
 }
}
function discard(win){
 win.clear();sessions.delete(win.id)
}
setInterval(()=>{
 for(const win of sessions.values())if(!win.loading&&Date.now()-win.touched>60000)discard(win)
 for(const [id,sub] of audioSubs)if(Date.now()-sub.touched>60000){
  for(const row of sub.rows.values())parts.delete(row.key)
  audioSubs.delete(id)
 }
 for(const [id,until] of cool)if(until<Date.now())cool.delete(id)
},10000).unref()
export function registerAudioSub(id,url,source){
 const existing=audioSubs.get(id)
 if(existing&&existing.url===url.href&&fingerprint(existing.source)===fingerprint(source)){
  existing.touched=Date.now();return
 }
 if(existing)for(const row of existing.rows.values())parts.delete(row.key)
 audioSubs.set(id,{url:url.href,source,rows:new Map(),mapCache:new Map(),touched:Date.now()})
}
export async function audioSubManifest(id,pools,send=request){
 const sub=audioSubs.get(id)
 if(!sub||!fs.existsSync('private/captions.enabled'))return
 const originKey=fingerprint(sub.source)
 if(!allowed(pools.get(id),originKey))return
 sub.touched=Date.now()
 try{
  const signal=AbortSignal.timeout(5000)
  const target=new URL(sub.url)
  checkTarget(sub.source,target)
  const res=await send(target,{source:sub.source,own:sub.source.own,signal})
  if(!res.ok)return
  const base=new URL(res.url||target)
  const body=(await readText(res)).trim()
  if(!body.startsWith('#EXTM3U'))return
  const seq=Number(body.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/)?.[1]||0)
  const targetDur=Number(body.match(/#EXT-X-TARGETDURATION:(\d+)/)?.[1]||6)
  const mapUri=body.match(/#EXT-X-MAP:[^\n]*URI="([^"]+)"/)?.[1]
  let initBytes=null
  if(mapUri){
   const mapUrl=new URL(mapUri,base)
   if(sub.mapCache.has(mapUrl.href))initBytes=sub.mapCache.get(mapUrl.href)
   else{
    checkTarget(sub.source,mapUrl)
    const mr=await send(mapUrl,{source:sub.source,own:sub.source.own,signal})
    if(mr.ok){
     const chunks=[];for await(const c of mr.body)chunks.push(c)
     initBytes=Buffer.concat(chunks)
     if(sub.mapCache.size>4)sub.mapCache.clear()
     sub.mapCache.set(mapUrl.href,initBytes)
    }
   }
  }
  const items=[];let dur=0
  for(const line of body.split(/\r?\n/).map(x=>x.trim())){
   if(line.startsWith('#EXTINF:'))dur=parseFloat(line.slice(8))
   else if(line&&!line.startsWith('#')&&dur>0){
    items.push({url:new URL(line,base),duration:dur})
    dur=0
   }
  }
  const tail=items.slice(-5)
  if(!tail.length)return
  const startSeq=seq+Math.max(0,items.length-tail.length)
  for(const item of tail){
   if(sub.rows.has(item.url.href))continue
   const row={id,origin:originKey,duration:item.duration,key:randomUUID()}
   sub.rows.set(item.url.href,row)
   parts.set(row.key,row)
   row.sub=(async()=>{
    checkTarget(sub.source,item.url)
    const sr=await send(item.url,{source:sub.source,own:sub.source.own,signal:AbortSignal.timeout(6000)})
    if(!sr.ok)return 'WEBVTT\n\n'
    const chunks=[];let n=0
    for await(const c of sr.body){n+=c.length;if(n>6*MB)throw Error();chunks.push(c)}
    const media=Buffer.concat(chunks)
    row.data=initBytes?Buffer.concat([initBytes,media]):media
    return await caption(row)
   })().catch(()=>'WEBVTT\n\n')
   while(sub.rows.size>12){
    const firstKey=sub.rows.keys().next().value
    parts.delete(sub.rows.get(firstKey).key)
    sub.rows.delete(firstKey)
   }
  }
  const lines=['#EXTM3U','#EXT-X-VERSION:6','#EXT-X-TARGETDURATION:'+Math.max(4,Math.ceil(targetDur)),'#EXT-X-MEDIA-SEQUENCE:'+startSeq]
  for(const item of tail){
   const row=sub.rows.get(item.url.href)
   lines.push('#EXTINF:'+item.duration.toFixed(3)+',','/buffer/'+row.key+'.vtt')
  }
  return lines.join('\n')+'\n'
 }catch{return}
}
export function continuous(id,pools){
 const win=sessions.get(id)
 return !!win?.rows.length&&Date.now()-win.updated<35000+(win.hold||0)&&win.rows.every(row=>allowed(pools.get(id),row.origin))
}
export function reserve(id){
 const win=sessions.get(id)
 if(!win?.rows.length)return
 const published=win.published()
 const pending=win.rows.filter(x=>x.number>published.at(-1).number)
 return {costPercent:win.pace?Math.round(win.pace.cost*100):undefined,stressed:win.pace?.stressed,pendingSeconds:Math.round(pending.reduce((n,x)=>n+x.duration,0)),edgeRecoveredAt:win.edgeRecoveredAt,switches:win.switchCount||0,levels:win.levels?.map(l=>l.height)||[],seconds:Math.round(published.reduce((n,x)=>n+x.duration,0)),standby:win.spare.length,
  switchedAt:win.switchedAt,gapMs:win.jump}
}
async function loadNative(row,level,send=request){
 const signal=AbortSignal.timeout(3000)
 const source=row.scoped
 checkTarget(source,level.url)
 const response=await send(level.url,{source,own:source.own,signal})
 const list=parseMedia((await readText(response)).trim(),new URL(response.url||level.url))
 const next=corresponding(row,list)
 if(!next)throw Error('unaligned')
 const dated=Number.isFinite(row.date)&&Number.isFinite(next.date)
 if(!dated&&!row.data)throw Error('unknown timeline')
 const data=await download(next,response.edge?{...source,edge:response.edge}:source,signal,send)
 if(!dated&&!synchronized(row.data,data))throw Error('PTS mismatch')
 return data
}
export function sendTS(r,data,range){
 r.setHeader('Content-Type','video/mp2t')
 r.setHeader('Cache-Control','private, max-age=30')
 r.setHeader('Accept-Ranges','bytes')
 const m=range?.match(/^bytes=(\d+)-(\d*)$/)
 if(m){
  const start=Number(m[1]),end=m[2]?Math.min(data.length-1,Number(m[2])):data.length-1
  if(start>end)return r.writeHead(416,{'Content-Range':'bytes */'+data.length}).end()
  r.statusCode=206
  r.setHeader('Content-Range','bytes '+start+'-'+end+'/'+data.length)
  data=data.subarray(start,end+1)
 }
 r.setHeader('Content-Length',data.length)
 return r.end(data)
}
export async function bufferPart(path,pools,allow,r,range){
 const m=path.match(/^\/buffer\/([a-f0-9-]+)(?:\/(\d{2,4}|avc))?\.(ts|vtt)$/)
 const part=m&&parts.get(m[1])
 if(!part||!allow(part.id)||!allowed(pools.get(part.id),part.origin))return r.writeHead(404).end()
 if(m[3]==='ts'){
  if(m[2]==='avc'){
   if(!fs.existsSync('private/hd.enabled'))return r.writeHead(503).end()
   const bytes=await rendition(part,360,loadNative,true)
   if(!bytes)return r.writeHead(503,{'Retry-After':'1'}).end()
   if(!allow(part.id)||!allowed(pools.get(part.id),part.origin))return r.writeHead(404).end()
   return sendTS(r,bytes,range)
  }
  const height=Number(m[2]||0)
  if(height&&!sessions.get(part.id)?.levels?.some(x=>x.height===height)){
   return sendTS(r,part.data,range)
  }
  const level=sessions.get(part.id)?.levels?.find(x=>x.height===height)
  const data=level?.direct&&level.origin===part.origin?part.data:await rendition(part,height,loadNative,level?.compat)
  if(!data)return r.writeHead(503,{'Retry-After':'1'}).end()
  if(!allowed(pools.get(part.id),part.origin))return r.writeHead(404).end()
  return sendTS(r,data,range)
 }
 if(!part.sub)return r.writeHead(404).end()
 const text=await Promise.race([part.sub,wait(11500).then(()=>'WEBVTT\n\n')])
 if(!allowed(pools.get(part.id),part.origin))return r.writeHead(404).end()
 r.setHeader('Content-Type','text/vtt; charset=utf-8')
 r.end(text||'WEBVTT\n\n')
}
export async function relay(id,mode,active,pools,height=0){
 const pool=pools.get(id)
 let win=sessions.get(id)
 if(win&&win.rows.some(row=>!allowed(pool,row.origin))){discard(win);win=null}
 const translate=supportsCaptions(id)&&fs.existsSync('private/captions.enabled')
 if(win&&win.translate!==translate&&mode==='live'&&!win.loading){discard(win);win=null}
 if(!win){
  if(!pool||!active||!pool.ready.length||sessions.size>=MAX_WINDOWS||cool.get(id)>Date.now())return
  win=new Window(id,translate);sessions.set(id,win)
 }
 win.touched=Date.now()
 const refresh=()=>{
  const pool=pools.get(id)
  if(!pool||pool.restricted||sessions.get(id)!==win)return
  const primary=win.active
  const lines=[primary,...pool.ready.filter(x=>x.url!==primary.url)].filter(x=>allowed(pool,fingerprint(x)))
  return win.update(lines,batch=>sessions.get(id)===win&&batch.every(row=>allowed(pools.get(id),row.origin)))
 }
 if(active)win.active=active
 if(pool?.restricted&&Date.now()-win.updated>=35000+(win.hold||0)){discard(win);return}
 if(!win.timer)win.timer=setInterval(()=>{
  if(Date.now()-win.touched<30000&&!win.loading&&Date.now()-win.updated>=Math.max(1200,win.target*300)){
   refresh()?.catch(()=>{})
  }
 },1000).unref()
 try{
  const work=refresh()
  // A slow upstream must not block HLS clients from reading the reserve.
  if(win.rows.length&&Date.now()-win.updated<35000+(win.hold||0))work?.catch(()=>{})
  else await work
 }catch{
  if(!win.rows.length||Date.now()-win.updated>=35000+(win.hold||0)){
   discard(win);cool.set(id,Date.now()+15000);return
  }
 }
 if(!win.rows.length||win.rows.some(row=>!allowed(pools.get(id),row.origin)))return
 if(mode==='sub'&&!win.translate)return
 if(mode==='safe'&&fs.existsSync('private/hd.enabled'))return win.manifest(false,'avc')
 if(mode==='safe')mode='live'
 if(mode==='mobile'||mode==='live'||mode==='quality'||mode==='select'){
  if(!win.levels||Date.now()-win.probed>30000){
   win.probing??=ladder(win.rows.at(-1)).finally(()=>{win.probing=null})
   win.levels=await win.probing
   win.probed=Date.now()
  }
  if(mode==='mobile'){
   // Avoid a master round trip and on-demand encoding for a compatible feed.
   if(win.translate)return master(id,win.levels,true)
   if(win.levels[0]?.compat)return win.manifest(false,win.levels.find(x=>x.audioOnly)?.height||'avc')
   return win.manifest()
  }
  if(mode==='select'){
   const selected=win.levels.filter(l=>l.height===height)
   return master(id,selected.length?selected:win.levels,win.translate,true)||win.manifest()
  }
  if(mode==='live')return master(id,win.levels,win.translate,!!win.levels[0]?.compat)||win.manifest()
  if(win.levels.some(x=>x.height===height))return win.manifest(false,height)
 }
 return win.manifest(mode==='sub')
}
