import fs from 'node:fs'
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {channels,groups} from './directory.mjs'
const derive=promisify(scrypt),file='private/audience.json'
const sessions=new Map(),attempts=new Map(),groupOf=new Map(channels.map(([id,,,g])=>[id,g]))
const random=()=>randomBytes(32).toString('hex')
let db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{public:groups.map((_,i)=>i),users:[]}
export function audience(){
 return {public:db.public,users:db.users.map(({name,access,disabled})=>({name,access,disabled}))}
}
export async function changeAudience(c){
 if(!Array.isArray(c.access)||c.access.some(i=>!Number.isInteger(i)||!groups[i]))throw Error()
 const access=[...new Set(c.access)]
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
 if(c.action==='public')next.public=access
 else if(c.action==='account'){
  const old=next.users.find(x=>x.name===name)
  if(!old&&(!credential||next.users.length>=1000))throw Error()
  next.users=next.users.filter(x=>x.name!==name)
  if(!c.remove)next.users.push({...old,...credential,name,access,disabled:!!c.disabled})
 }else throw Error()
 fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600})
 fs.renameSync(file+'.tmp',file)
 db=next
 for(const [key,v] of sessions)if(v.name===name)sessions.delete(key)
}
function ticket(q){return q.headers.cookie?.match(/(?:^|;\s*)__Host-qk=([0-9a-f]{64})(?:;|$)/)?.[1]}
export function viewer(q){
 const session=sessions.get(ticket(q))
 const user=session?.expires>Date.now()&&db.users.find(x=>x.name===session.name&&!x.disabled)
 return {name:user?.name||'',allow:id=>id==='demo'||db.public.includes(groupOf.get(id))||!!user?.access?.includes(groupOf.get(id))}
}
let pending=0
export async function login(q,r){
 const end=(code,name='')=>{r.writeHead(code,{'Content-Type':'application/json'});r.end(JSON.stringify({name}))}
 if(q.method==='GET')return end(200,viewer(q).name)
 if(q.method!=='POST'||!/^application\/json(?:;|$)/i.test(q.headers['content-type']||''))return end(415)
 let body=''
 try{
  q.setEncoding('utf8')
  for await(const chunk of q){body+=chunk;if(body.length>2048)return end(413)}
  const {name,password,logout}=JSON.parse(body)
  const cookie=(key,age)=>r.setHeader('Set-Cookie','__Host-qk='+key+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age)
  if(logout){sessions.delete(ticket(q));cookie('',0);return end(200)}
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
  sessions.delete(ticket(q))
  const key=random()
  sessions.set(key,{name,expires:now+86400000})
  cookie(key,86400)
  end(200,name)
 }catch{end(400)}
}
