import {audience,changeAudience} from './accounts.mjs'
import fs from 'node:fs'
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto'
import {ids} from './directory.mjs'
import {external} from './network.mjs'
import {candidates,directoryNames,permittedCandidates} from './auto.mjs'
const path='private/lines.json'
const policyFile='private/providers.json'
export function providers(){
 return fs.existsSync(policyFile)?JSON.parse(fs.readFileSync(policyFile,'utf8')):{origins:[]}
}
export function saveProviders(change){
 const existing=providers()
 const items=candidates()
 const allowed=new Set([...existing.origins,...existing.excluded||[],...items.map(c=>new URL(c.url).origin)])
 const directories=change.directories??existing.directories??[]
 const excluded=change.excluded??existing.excluded??[]
 if(!Array.isArray(directories)||directories.some(k=>typeof k!=='string'||!Object.hasOwn(directoryNames,k)))throw Error()
 if(!Array.isArray(excluded)||excluded.some(v=>!allowed.has(v)||external(v).origin!==v))throw Error()
 if(!Array.isArray(change.origins)||change.origins.some(v=>!allowed.has(v)||external(v).origin!==v))throw Error()
 const enabled=change.origins.length||directories.length
 if(enabled&&!(Date.parse(change.until)>Date.now()))throw Error()
 if(excluded.some(v=>change.origins.includes(v)))throw Error()
 const rule={origins:[...new Set(change.origins)],directories:[...new Set(directories)],excluded:[...new Set(excluded)],until:enabled?new Date(change.until).toISOString():null}
 rule.expand=(change.expand??existing.expand)!==false
 rule.cdns={}
 rule.autoEdges=(change.autoEdges??existing.autoEdges)!==false
 rule.channelEdges=(change.channelEdges??existing.channelEdges)===true
 rule.regionalEdges=(change.regionalEdges??existing.regionalEdges)===true
 rule.anyEdge=(change.anyEdge??existing.anyEdge)===true
 rule.rotation={}
 const active=new Set([...rule.origins,...permittedCandidates(items,rule).map(x=>new URL(x.url).origin)])
 for(const origin of active){
  const list=(change.cdns??existing.cdns)?.[origin]??[]
  if(!Array.isArray(list)||list.length>30||list.some(v=>typeof v!=='string'||external(v).origin!==v))throw Error()
  const rotation=(change.rotation??existing.rotation)?.[origin]??[]
  if(!Array.isArray(rotation)||rotation.length>30||rotation.some(v=>!list.includes(v)))throw Error()
  if(rotation.length)rule.rotation[origin]=[...new Set(rotation)]
  if(list.length)rule.cdns[origin]=[...new Set(list)]
 }
 fs.writeFileSync(policyFile+'.tmp',JSON.stringify(rule),{mode:0o600})
 fs.renameSync(policyFile+'.tmp',policyFile)
}
export function entries(){
 return fs.existsSync(path)?JSON.parse(fs.readFileSync(path,'utf8')):[]
}
export function validate(row){
 const id=row.id
 if(!ids.includes(id)&&id!=='subscription')throw Error()
 const url=external(row.url)
 if(id==='subscription'&&url.protocol!=='https:')throw Error()
 const until=new Date(row.until).toISOString()
 if(Date.parse(until)<=Date.now()||!Array.isArray(row.origins)||row.origins.length>30)throw Error()
 const origins=[...new Set(row.origins.map(v=>{
  const u=external(v)
  if(u.pathname!=='/'||u.search)throw Error()
  return u.origin
 }))]
 if(id==='subscription'&&!origins.length)throw Error()
 return {id,url:url.href,until,origins,priority:row.priority===2?2:1}
}
export async function admin(q,r,report,status,retryOffline){
 r.setHeader('Content-Type','application/json')
 r.setHeader('Cache-Control','private, no-store')
 const fail=code=>r.writeHead(code).end('{}')
 try{
  if(!fs.existsSync('private/key.sha256'))return fail(503)
  const key=fs.readFileSync('private/key.sha256','utf8').trim()
  const token=q.headers.authorization||''
  const digest=createHash('sha256').update(token.slice(7)).digest('hex')
  if(!token.startsWith('Bearer ')||key.length!==64||!timingSafeEqual(Buffer.from(digest),Buffer.from(key)))return fail(401)
  if(q.method==='POST'){
   if(q.headers['content-type']!=='application/json')return fail(415)
   let body=''
   q.setEncoding('utf8')
   for await(const p of q){body+=p;if(body.length>32768)return fail(413)}
   const change=JSON.parse(body)
   if(['public','account','revoke'].includes(change.action))await changeAudience(change)
   else if(change.action==='retryOffline'){if(!retryOffline())return fail(429)}
   else if(change.action==='providers')saveProviders(change)
   else{
   const rows=entries()
   const index=rows.findIndex(x=>x.key===change.key)
   if(change.key&&index<0)return fail(409)
   if(change.remove&&index>=0)rows.splice(index,1)
   else{
    const item=validate(change)
    if(rows.some((x,i)=>i!==index&&x.url===item.url&&x.id===item.id))return fail(409)
    if(index>=0)rows[index]={...item,key:change.key}
    else rows.push({...item,key:randomUUID()})
   }
   if(rows.length>120||rows.filter(x=>x.id==='subscription').length>12)return fail(400)
   fs.writeFileSync(path+'.tmp',JSON.stringify(rows),{mode:0o600})
   fs.renameSync(path+'.tmp',path)
   }
  }else if(q.method!=='GET')return fail(405)
  const rule=providers(),items=candidates()
  const enabled=permittedCandidates(items,rule)
  const automaticOrigins=[...new Set(enabled.map(x=>new URL(x.url).origin).filter(origin=>!rule.origins.includes(origin)))]
  r.end(JSON.stringify({audience:audience(),status:status(),rows:entries(),providers:rule,directoryNames,automaticOrigins,candidates:items,report:report()}))
 }catch{fail(400)}
}
