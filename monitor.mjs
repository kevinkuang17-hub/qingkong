import {automatic,discover,stats} from './auto.mjs'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {ids,local,parse} from './sources.mjs'
import {feeds} from './feeds.mjs'
let ownOrigin
export const config=Object.create(null)
const states={},versions={},lastCheck={},failures={},attempted={}
let remote={},sync='off',syncedAt=0,localError=false,lastPoll=0,busy=false
const valid=s=>s&&Date.parse(s.until)>Date.now()
export function status(){
 return {auto:stats,sync,syncedAt,localError,channels:ids.map(id=>({id,state:config[id]&&!valid(config[id])?'expired':states[id]||'empty',checked:lastCheck[id],version:versions[id]}))}
}
async function get(url,signal,segment=false){
 const res=await fetch(url,{signal,redirect:'error',headers:segment?{Range:'bytes=0-1023'}:{}})
 if(!res.ok){await res.body?.cancel();throw Error()}
 let total=0
 const parts=[]
 for await(const chunk of res.body){
  if(segment){
   if(!chunk.length||/text\/html|application\/json/i.test(res.headers.get('content-type')||'')||/^\s*</.test(Buffer.from(chunk).toString('utf8',0,20)))throw Error()
   return true
  }
  total+=chunk.length
  if(total>2097152)throw Error()
  parts.push(chunk)
 }
 if(segment)throw Error()
 return Buffer.concat(parts).toString()
}
async function check(s){
 const signal=AbortSignal.timeout(6500)
 let url=new URL(s.url)
 try{
  for(let i=0;i<3;i++){
   const body=(await get(url,signal)).trim()
   if(!body.startsWith('#EXTM3U'))return false
   const refs=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
   const master=body.includes('#EXT-X-STREAM-INF:')
   if(!refs.length||!master&&!body.includes('#EXTINF:'))return false
   const next=new URL(master?refs[0]:refs.at(-1),url)
   if(next.origin!==url.origin||next.username||next.password||(s.own&&!next.pathname.startsWith(new URL('.',s.url).pathname)))return false
   url=next
   if(!master)return await get(url,signal,true)
  }
 }catch{}
 return false
}
function mark(id,state){
 if(states[id]!==state&&!(state==='empty'&&!states[id]))console.log(new Date().toISOString(),id,state)
 states[id]=state
}
function clear(id,state){
 delete config[id];delete versions[id];if(state!=='offline')delete attempted[id];failures[id]=0;mark(id,state)
}
async function probe(id,s){
 if(!valid(s)){clear(id,s?'expired':'empty');return}
 const old=config[id]
 if(attempted[id]===s.url&&Date.now()-lastCheck[id]<(states[id]==='online'?30000:15000)){
  if(old?.url===s.url)old.until=s.until
  return
 }
 attempted[id]=s.url
 if(old&&!valid(old))clear(id,'expired')
 const changed=config[id]?.url!==s.url
 if(!changed){
  config[id]=s

 }else if(!config[id])mark(id,'checking')
 if(await check(s)&&valid(s)){
  if(changed){versions[id]=randomUUID();console.log(new Date().toISOString(),id,'source-updated')}
  config[id]=s;failures[id]=0;mark(id,'online')
 }else if(changed&&valid(config[id])&&await check(config[id])){
  config[id].until=new Date(Math.min(Date.parse(config[id].until),Date.parse(s.until))).toISOString()
  mark(id,'fallback')
 }else if(!changed&&!failures[id]){
  failures[id]=1;mark(id,'unstable')
 }else clear(id,'offline')
 lastCheck[id]=Date.now()
}
async function poll(){
 if(busy)return
 busy=true
 try{
  if(!fs.existsSync('subscription.json')){remote={};sync='off';lastPoll=0;syncedAt=0}
  else if(Date.now()-lastPoll>=30000){
   lastPoll=Date.now()
   try{
    const sub=JSON.parse(fs.readFileSync('subscription.json','utf8'))
    const link=new URL(sub.url)
    if(link.protocol!=='https:'||!Array.isArray(sub.origins)||!valid(sub))throw Error()
    const data=parse(await get(link,AbortSignal.timeout(8000)),sub.until,sub.origins)
    if(data.skipped.length&&!Object.keys(data.out).length)throw Error()
    for(const obj of Object.values(data.out))obj.until=new Date(Math.min(Date.parse(obj.until),Date.parse(sub.until))).toISOString()
    remote=data.out;syncedAt=Date.now();sync='ok'
   }catch{if(sync!=='error')console.error('subscription failed');sync='error'}
  }
  discover(get)
  const all={...automatic(),...remote,...local(),...feeds(ownOrigin)}
  localError=false
  const queue=[...ids]
  await Promise.all(Array.from({length:6},async()=>{
   while(queue.length){const id=queue.shift();await probe(id,all[id])}
  }))
 }catch{if(!localError)console.error('invalid local configuration');localError=true}
 finally{busy=false}
}
export function startMonitor(origin){
 ownOrigin=origin
 poll()
 setInterval(poll,3000).unref()
}
