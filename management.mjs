import fs from 'node:fs'
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto'
import {ids} from './directory.mjs'
import {external} from './network.mjs'
import {candidates} from './auto.mjs'
const path='private/lines.json'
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
export async function admin(q,r,report){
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
  }else if(q.method!=='GET')return fail(405)
  r.end(JSON.stringify({rows:entries(),candidates:candidates(),report:report()}))
 }catch{fail(400)}
}
