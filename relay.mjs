import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {request,checkTarget,readText} from './network.mjs'
import {channels} from './directory.mjs'

const english=new Set(channels.filter(c=>c[3]===5).map(c=>c[0]))
const sessions=new Map(),parts=new Map(),cool=new Map()
const MB=1024*1024
let translating=Promise.resolve(),queued=0
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function stamp(seconds){return new Date(seconds*1000).toISOString().slice(11,23)}
export function vtt(data,duration){
 let out='WEBVTT\n'
 if(!Number.isInteger(data?.pts)||!Array.isArray(data.cues))return out+'\n'
 out+='X-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:'+data.pts+'\n\n'
 for(const [a,b,text] of data.cues){
  if(a>=0&&b>a&&a<duration)out+=stamp(a)+' --> '+stamp(Math.min(b,duration))+'\n'+String(text).replace(/[<>\r\n]/g,' ')+'\n\n'
 }
 return out
}
function caption(part){
 if(queued>=6)return Promise.resolve('WEBVTT\n\n')
 queued++
 const task=translating.then(async()=>{
  if(!parts.has(part.key))return 'WEBVTT\n\n'
  const url=process.env.TV_CAPTION_URL||'http://captions:8765/translate'
  const res=await fetch(url,{method:'POST',body:part.data,redirect:'error',signal:AbortSignal.timeout(12000)})
  if(!res.ok)throw Error()
  return vtt(await res.json(),part.duration)
 }).catch(()=>'WEBVTT\n\n').finally(()=>queued--)
 translating=task
 return task
}
function fingerprint(s){return JSON.stringify([s.url,s.origins,s.rotation,s.key,s.own])}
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
 let url=new URL(s.url)
 if(s.entry?.expires>Date.now()){
  url=new URL(s.entry.url)
  s={...s,edge:s.entry.edge}
 }
 for(let depth=0;depth<3;depth++){
  checkTarget(s,url)
  const res=await send(url,{source:s,own:s.own,signal})
  if(!res.ok)throw Error('upstream')
  if(res.edge)s={...s,edge:res.edge}
  const base=new URL(res.url||url)
  const body=(await readText(res)).trim()
  if(!body.includes('#EXT-X-STREAM-INF:'))return {list:parseMedia(body,base),source:s}
  // Only muxed variants. External audio needs the original master.
  const choices=[...body.matchAll(/#EXT-X-STREAM-INF:([^\n]+)\r?\n([^#\r\n]+)/g)]
   .filter(m=>!m[1].includes('AUDIO='))
   .map(m=>({url:new URL(m[2].trim(),base),height:Number(m[1].match(/RESOLUTION=\d+x(\d+)/)?.[1]||720)}))
  if(!choices.length)throw Error('external audio')
  url=choices.sort((a,b)=>Math.abs(a.height-720)-Math.abs(b.height-720))[0].url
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
 return standby.slice(-1)
}
export class Window {
 constructor(id,translate=false){
  this.id=id;this.translate=translate;this.next=0;this.skipped=0
  this.spare=[];this.rows=[];this.touched=Date.now();this.target=0;this.updated=0
 }
 clear(){
  for(const row of this.rows)parts.delete(row.key)
  this.rows=[];this.spare=[];clearInterval(this.timer)
 }
 async warm(source,send=request){
  if(this.warming)return this.warming
  const key=fingerprint(source)
  const signal=AbortSignal.timeout(6000)
  this.warming=(async()=>{
   const {list,source:scoped}=await pull(source,signal,send)
   const cached=this.spare.filter(x=>x.origin===key&&Date.now()-x.at<65000)
   const last=this.rows.at(-1)
   const start=Number.isFinite(last?.date)?list.findIndex(x=>end(x)>end(last)+400):-1
   const window=start>=0?list.slice(start,start+4):list.slice(-3)
   const todo=window.filter(x=>!cached.some(y=>y.seq===x.seq&&y.url.pathname===x.url.pathname))
   const loaded=await Promise.all(todo.map(async x=>{
    const data=await download(x,scoped,signal,send)
    return {...x,data,hash:mark(data),origin:key,at:Date.now()}
   }))
   this.spare=[...cached,...loaded].sort((a,b)=>a.seq-b.seq)
   while(this.spare.length&&(this.spare.length>16||sizeOf(this.spare)+sizeOf(this.ahead||[])>32*MB))this.spare.shift()
  })().finally(()=>{this.warming=null})
  return this.warming
 }
 async batch(source,send=request){
  const signal=AbortSignal.timeout(6500)
  const key=fingerprint(source)
  const last=this.rows.at(-1)
  if(last&&last.origin!==key){
   const select=()=>align(this.rows,this.spare.filter(x=>x.origin===key&&Date.now()-x.at<65000))
   let next=select()
   if(!next.length){await this.warm(source,send);next=select()}
   if(!next.length)throw Error('behind')
   if(next.some(x=>Math.round(x.duration)>this.target))throw Error('long segment')
   return next.slice(0,3)
  }
  if(last&&this.ahead?.[0]?.origin===key&&this.ahead[0].seq===last.seq+1){
   return this.ahead.slice(0,3)
  }
  const {list,source:scoped}=await pull(source,signal,send)
  let add=list.slice(-3)
  if(last){
   add=list.filter(x=>x.seq>last.seq).slice(0,4)
   if(!add.length&&Date.now()-this.updated>Math.max(6000,1.6*this.target*1000))throw Error('stalled')
  }else{
   // Start sufficiently far behind live for a short outage, without waiting
   // for a buffer to fill in real time.
   let seconds=0,count=0
   for(const part of list.slice(-6).reverse()){
    seconds+=part.duration;count++
    if(seconds>=24)break
   }
   add=list.slice(-Math.max(3,count))
  }
  if(add.some(x=>this.target&&Math.round(x.duration)>this.target))throw Error('long segment')
  const batch=await Promise.all(add.map(async x=>{
   const data=await download(x,scoped,signal,send)
   return {...x,data,hash:mark(data),origin:key}
  }))
  return batch
 }
 append(batch){
  if(!batch.length)return
  if(!this.target)this.target=Math.max(4,...batch.map(x=>Math.ceil(x.duration)))
  for(const x of batch){
   const last=this.rows.at(-1)
   const disc=!!last&&(x.disc||x.origin!==last.origin||x.seq!==last.seq+1)
   const row={...x,disc,key:randomUUID(),number:this.next++,id:this.id}
   this.rows.push(row);parts.set(row.key,row)
   if(this.translate)row.sub=caption(row)
   while(this.rows.length>9||sizeOf(this.rows)>40*MB){
    const removed=this.rows.shift()
    if(removed.disc)this.skipped++
    parts.delete(removed.key)
   }
  }
  this.updated=Date.now()
 }
 manifest(sub=false){
  const rows=this.rows.slice(-6)
  const skipped=this.skipped+this.rows.slice(0,-rows.length).filter(x=>x.disc).length
  const lines=['#EXTM3U','#EXT-X-VERSION:6','#EXT-X-TARGETDURATION:'+this.target,
   '#EXT-X-MEDIA-SEQUENCE:'+rows[0].number,'#EXT-X-DISCONTINUITY-SEQUENCE:'+skipped]
  const seconds=rows.reduce((n,x)=>n+x.duration,0)
  if(seconds>0)lines.push('#EXT-X-START:TIME-OFFSET=-'+Math.min(24,seconds).toFixed(3))
  for(const row of rows){
   if(row.disc)lines.push('#EXT-X-DISCONTINUITY')
   lines.push('#EXTINF:'+row.duration.toFixed(3)+',','/buffer/'+row.key+(sub?'.vtt':'.ts'))
  }
  return lines.join('\n')+'\n'
 }
 async update(sources,valid,send=request){
  if(this.loading)return this.loading
  if(Date.now()-this.lastCheck<1300)return
  this.loading=(async()=>{
   const current=this.rows.at(-1)?.origin
   const order=[...sources].sort((a,b)=>Number(fingerprint(b)===current)-Number(fingerprint(a)===current))
   const primary=order[0],backup=order[1]
   if(!primary)throw Error('offline')
   if(backup&&Date.now()-(this.lastWarm||0)>=Math.max(2000,this.target*500)){
    this.lastWarm=Date.now()
    this.warm(backup,send).catch(()=>{})
   }
   const first=this.batch(primary,send)
   let batch
   if(backup){
    // Hedge a slow request, but give the active feed preference.
    const other=Promise.race([wait(1500),first.catch(()=>null)]).then(async completed=>{
     if(completed)return completed
     let best,score=Infinity
     for(const alternative of order.slice(1,4)){
      try{
       const result=await this.batch(alternative,send)
       if(!result.length)continue
       const gap=Math.abs(result[0].date-end(this.rows.at(-1)||{}))
       if(!Number.isFinite(gap)||gap<500)return result
       if(gap<score){score=gap;best=result}
      }catch{}
     }
     if(!best)throw Error('backup')
     return best
    })
    batch=await Promise.any([first,other])
   }else batch=await first
   if(!valid(batch))throw Error('revoked')
   if(batch.length&&current&&current!==batch[0].origin){
    this.ahead=this.spare.filter(x=>x.origin===batch[0].origin&&x.seq>batch.at(-1).seq)
    this.spare=[]
    this.lastWarm=0
    this.switchedAt=Date.now()
    this.jump=Number.isFinite(batch[0].date)&&Number.isFinite(this.rows.at(-1).date)?Math.round(batch[0].date-end(this.rows.at(-1))):null
   }
   if(batch.length&&this.ahead?.length)this.ahead=this.ahead.filter(x=>x.origin===batch[0].origin&&x.seq>batch.at(-1).seq)
   this.append(batch)
   this.lastCheck=Date.now()
  })().finally(()=>{this.loading=null})
  return this.loading
 }
}
function discard(win){
 win.clear();sessions.delete(win.id)
}
setInterval(()=>{
 for(const win of sessions.values())if(!win.loading&&Date.now()-win.touched>45000)discard(win)
 for(const [id,until] of cool)if(until<Date.now())cool.delete(id)
},10000).unref()
export function continuous(id,pools){
 const win=sessions.get(id)
 return !!win?.rows.length&&Date.now()-win.updated<35000&&win.rows.every(row=>allowed(pools.get(id),row.origin))
}
export function reserve(id){
 const win=sessions.get(id)
 if(!win?.rows.length)return
 return {seconds:Math.round(win.rows.slice(-6).reduce((n,x)=>n+x.duration,0)),standby:win.spare.length,
  switchedAt:win.switchedAt,gapMs:win.jump}
}
export async function bufferPart(path,pools,allow,r){
 const m=path.match(/^\/buffer\/([a-f0-9-]+)\.(ts|vtt)$/)
 const part=m&&parts.get(m[1])
 if(!part||!allow(part.id)||!allowed(pools.get(part.id),part.origin))return r.writeHead(404).end()
 if(m[2]==='ts'){
  r.setHeader('Content-Type','video/mp2t')
  return r.end(part.data)
 }
 const text=await Promise.race([part.sub,wait(7000).then(()=>'WEBVTT\n\n')])
 r.setHeader('Content-Type','text/vtt; charset=utf-8')
 r.end(text||'WEBVTT\n\n')
}
export async function relay(id,mode,active,pools){
 const pool=pools.get(id)
 let win=sessions.get(id)
 if(win&&win.rows.some(row=>!allowed(pool,row.origin))){discard(win);win=null}
 const translate=english.has(id)&&fs.existsSync('private/captions.enabled')
 if(win&&win.translate!==translate&&mode==='live'&&!win.loading){discard(win);win=null}
 if(!win){
  if(!pool||!active||!pool.ready.length||sessions.size>=4||cool.get(id)>Date.now())return
  win=new Window(id,translate);sessions.set(id,win)
 }
 win.touched=Date.now()
 const refresh=()=>{
  const pool=pools.get(id)
  if(!pool||sessions.get(id)!==win)return
  const primary=win.active
  const lines=[primary,...pool.ready.filter(x=>x.url!==primary.url)].filter(x=>allowed(pool,fingerprint(x)))
  return win.update(lines,batch=>sessions.get(id)===win&&batch.every(row=>allowed(pools.get(id),row.origin)))
 }
 if(active)win.active=active
 if(!win.timer)win.timer=setInterval(()=>{
  if(Date.now()-win.touched<25000&&!win.loading&&Date.now()-win.updated>=Math.max(1500,win.target*450)){
   refresh()?.catch(()=>{})
  }
 },2000).unref()
 try{
  await refresh()
 }catch{
  if(!win.rows.length||Date.now()-win.updated>35000){
   discard(win);cool.set(id,Date.now()+30000);return
  }
 }
 if(!win.rows.length||win.rows.some(row=>!allowed(pools.get(id),row.origin)))return
 if(mode==='sub'&&!win.translate)return
 if(mode==='live'&&win.translate)return '#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="zh",NAME="简体中文 · 自动翻译",LANGUAGE="zh-Hans",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="/sub/'+id+'.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=5000000,SUBTITLES="zh"\n/video/'+id+'.m3u8\n'
 return win.manifest(mode==='sub')
}
