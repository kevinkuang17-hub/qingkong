import fs from 'node:fs'
import {createHash,randomBytes,randomInt,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {groupOf,groups} from './directory.mjs'
const derive=promisify(scrypt),file='private/audience.json'
const attempts=new Map(),day=86400000,lifetime=180*day
const digest=key=>createHash('sha256').update(key).digest('hex')
const random=()=>randomBytes(32).toString('hex')
const suggested=['cctv1','cctv4','cctv13','cctv14','gdtv','gztv']
let db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{public:[],include:suggested,exclude:[],users:[]}
let sessions=new Map((db.sessions||[]).filter(([key,v])=>/^[0-9a-f]{64}$/.test(key)&&v.expires>Date.now()))
delete db.sessions
// Commit grants and revocations together. Raw cookies never enter the file.
function commit(next,records){
 const active=new Map([...records].filter(([,v])=>v.expires>Date.now()))
 fs.writeFileSync(file+'.tmp',JSON.stringify({...next,sessions:[...active]}),{mode:0o600,flush:true})
 fs.renameSync(file+'.tmp',file)
 db=next
 sessions=active
}
function extras(record){
 return {include:record.include||[],exclude:record.exclude||[]}
}
function normalize(list){
 if(list===undefined)return []
 if(!Array.isArray(list)||list.some(id=>!groupOf.has(id)))throw Error()
 return [...new Set(list)]
}
function allowed(record,id){
 return !record.exclude?.includes(id)&&(record.include?.includes(id)||(record.access??record.public).includes(groupOf.get(id)))
}
export function audience(){
 return {public:db.public,...extras(db),suggested,users:db.users.map(u=>({name:u.name,access:u.access,disabled:u.disabled,...extras(u)}))}
}
export async function changeAudience(c){
 if(c.action==='revoke'){
  if(!db.users.some(u=>u.name===c.name))throw Error()
  return commit(db,[...sessions].filter(([,v])=>v.name!==c.name))
 }
 if(!Array.isArray(c.access)||c.access.some(i=>!Number.isInteger(i)||!groups[i]))throw Error()
 const access=[...new Set(c.access)]
 const include=normalize(c.include),exclude=normalize(c.exclude)
 if(include.some(id=>exclude.includes(id)))throw Error()
 const name=c.name
 let credential
 if(c.action==='account'){
  if(typeof name!=='string'||!/^[a-z0-9_.-]{3,32}$/.test(name))throw Error()
  if(c.password){
   if(typeof c.password!=='string'||c.password.length<10||c.password.length>128)throw Error()
   const salt=random()
   credential={salt,hash:(await derive(c.password,salt,64)).toString('hex')}
  }
 }
 const next=structuredClone(db)
 if(c.action==='public')Object.assign(next,{public:access,include,exclude})
 else if(c.action==='account'){
  const old=next.users.find(x=>x.name===name)
  if(!old&&(!credential||next.users.length>=1000))throw Error()
  next.users=next.users.filter(x=>x.name!==name)
  if(!c.remove)next.users.push({...old,...credential,name,access,include,exclude,disabled:!!c.disabled})
 }else throw Error()
 const revoke=c.action==='account'&&(credential||c.remove||c.disabled)
 commit(next,revoke?[...sessions].filter(([,v])=>v.name!==name):sessions)
}
function rawTicket(q){return q.headers.cookie?.match(/(?:^|;\s*)__Host-qk=([0-9a-f]{64})(?:;|$)/)?.[1]}
function ticket(q){const key=rawTicket(q);return key&&digest(key)}
export function viewer(q,r){
 const key=ticket(q),session=sessions.get(key),now=Date.now()
 const user=session?.expires>now&&db.users.find(x=>x.name===session.name&&!x.disabled)
 if(r&&user&&session.expires<=now+lifetime-day){
  try{
   commit(db,new Map(sessions).set(key,{name:user.name,expires:now+lifetime}))
   cookie(r,rawTicket(q),lifetime/1000)
  }catch{console.warn('登录续期写入失败')}
 }
 return {name:user?.name||'',allow:id=>id==='demo'||allowed(db,id)||!!(user&&allowed(user,id))}
}
function cookie(r,key,age){
 r.setHeader('Set-Cookie','__Host-qk='+key+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age)
}
function issue(q,r,name){
 const records=new Map(sessions)
 records.delete(ticket(q))
 const key=random()
 records.set(digest(key),{name,expires:Date.now()+lifetime})
 commit(db,records)
 cookie(r,key,lifetime/1000)
}
let pending=0
export async function login(q,r){
 const end=(code,name='')=>{r.writeHead(code,{'Content-Type':'application/json'});r.end(JSON.stringify({name}))}
 if(q.method==='GET')return end(200,viewer(q,r).name)
 if(q.method!=='POST'||!/^application\/json(?:;|$)/i.test(q.headers['content-type']||''))return end(415)
 let body=''
 try{
  q.setEncoding('utf8')
  for await(const chunk of q){body+=chunk;if(body.length>2048)return end(413)}
  const {name,password,logout}=JSON.parse(body)
  if(logout){
   const key=ticket(q)
   if(sessions.has(key)){const next=new Map(sessions);next.delete(key);commit(db,next)}
   cookie(r,'',0);return end(200)
  }
  if(typeof name!=='string'||typeof password!=='string'||password.length>128)return end(400)
  const now=Date.now(),ip=q.headers['x-real-ip']||q.socket.remoteAddress
  for(const [k,v] of attempts)if(v.until<now)attempts.delete(k)
  for(const [k,v] of sessions)if(v.expires<now)sessions.delete(k)
  const rate=attempts.get(ip)||{until:now+60000,count:0}
  if(++rate.count>30||pending>=4||sessions.size>=5000)return end(429)
  attempts.set(ip,rate)
  const user=db.users.find(x=>x.name===name&&!x.disabled)
  pending++
  let hash
  try{hash=await derive(password,user?.salt||random(),64)}finally{pending--}
  if(!user||!db.users.includes(user)||!timingSafeEqual(hash,Buffer.from(user.hash,'hex')))return end(401)
  issue(q,r,name)
  end(200,name)
 }catch{end(400)}
}

// Two separate capabilities: scanning can approve but never redeem a login.
// Approval remains tied to the phone's current session until redemption.
const pairs=new Map(),starts=new Map()
export async function pair(q,r,base){
 const end=(status,body={})=>{r.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});r.end(JSON.stringify(body))}
 if(q.method!=='POST'||!base.startsWith('https://')||q.headers.origin!==base||q.headers['content-type']!=='application/json')return end(403)
 let raw=''
 try{
  q.setEncoding('utf8')
  for await(const chunk of q){raw+=chunk;if(raw.length>1024)return end(413)}
  const {action,token,proof}=JSON.parse(raw)
  const now=Date.now()
  for(const [k,v] of pairs)if(v.expires<=now)pairs.delete(k)
  for(const [k,v] of starts)if(v.until<=now)starts.delete(k)
  for(const [k,v] of sessions)if(v.expires<=now)sessions.delete(k)
  if(action==='start'){
   if(viewer(q).name)return end(409)
   const ip=q.headers['x-real-ip']||q.socket.remoteAddress
   const rate=starts.get(ip)||{count:0,until:now+60000}
   if(++rate.count>20||pairs.size>=1000||starts.size>=2000)return end(429)
   starts.set(ip,rate)
   const token=random(),proof=random(),code=String(randomInt(100000,1000000))
   pairs.set(token,{proof,code,expires:now+120000})
   return end(200,{token,proof,code,ttl:120})
  }
  const item=pairs.get(token)
  if(!item)return end(410)
  if(action==='poll'||action==='cancel'){
   if(proof!==item.proof)return end(403)
   if(action==='cancel'){pairs.delete(token);return end(200)}
   if(!item.session)return end(200,{state:item.scanned?'scanned':'waiting'})
   pairs.delete(token)
   const phone=sessions.get(item.session)
   if(!phone||viewer(q).name)return end(409)
   if(sessions.size>=5000)return end(429)
   issue(q,r,phone.name)
   return end(200,{state:'done'})
  }
  if(item.session)return end(409)
  if(action==='inspect'){item.scanned=true;return end(200,{code:item.code,name:viewer(q).name})}
  if(action!=='approve')return end(400)
  if(!viewer(q).name)return end(401)
  item.session=ticket(q)
  return end(200,{state:'approved'})
 }catch{return end(400)}
}
