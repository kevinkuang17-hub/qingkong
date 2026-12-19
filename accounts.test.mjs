import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {channels} from './directory.mjs'

test('public and per-account grants, QR confirmation and revocation',async t=>{
 const old=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-auth-'))
 t.after(()=>{process.chdir(old);fs.rmSync(temp,{recursive:true})})
 process.chdir(temp);fs.mkdirSync('private')
 const {audience,changeAudience,viewer,login,pair}=await import('./accounts.mjs?acl')
 const base='https://tv.example'
 async function post(body,cookie='',fn=pair,origin=base){
  const q=Readable.from([JSON.stringify(body)])
  q.method='POST';q.headers={origin,cookie,'x-real-ip':'test','content-type':'application/json'}
  const r={setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},writeHead(c){this.status=c},end(s){this.body=JSON.parse(s)}}
  await fn(q,r,base)
  return r
 }
 const view=cookie=>viewer({headers:{cookie}})
 assert.deepEqual(channels.filter(([id])=>view('').allow(id)).map(([id])=>id).sort(),audience().suggested.sort())
 await assert.rejects(changeAudience({action:'public',access:[],include:['unknown']}))
 await changeAudience({action:'public',access:[0],exclude:['cctv5'],include:['qingtian']})
 assert.ok(view('').allow('qingtian')&&!view('').allow('cctv5'))
 const credentials={name:'sample',password:'temporary pass'}
 const account={action:'account',name:'sample',access:[6],exclude:['jinyun'],include:['cctv5']}
 await changeAudience({...account,...credentials})
 assert.ok(!JSON.stringify(audience()).includes('hash'))
 const phone=(await post(credentials,'',login)).cookie
 assert.ok(view(phone).allow('cctv5')&&view(phone).allow('cctv1')&&view(phone).allow('xtlife')&&!view(phone).allow('jinyun'))
 const start=async()=> (await post({action:'start'})).body
 const a=await start(),poll={action:'poll',token:a.token,proof:a.proof},approve={action:'approve',token:a.token}
 assert.equal((await post(approve,phone,pair,'https://other.example')).status,403)
 assert.equal((await post(approve)).status,401)
 assert.equal((await post({...poll,proof:'bad'})).status,403)
 assert.equal((await post({action:'inspect',token:a.token},phone)).body.code,a.code)
 assert.equal((await post(poll)).body.state,'scanned')
 assert.equal((await post(approve,phone)).status,200)
 const pc=await post(poll)
 assert.equal(view(pc.cookie).name,'sample')
 assert.equal((await post(poll)).status,410)
 const b=await start()
 await post({...b,action:'cancel'})
 assert.equal((await post({...b,action:'approve'},phone)).status,410)
 const c=await start()
 await post({...c,action:'approve'},phone)
 await changeAudience({...account,disabled:true})
 assert.equal((await post({...c,action:'poll'})).status,409)
 assert.equal(view(pc.cookie).name,'')
 const d=await start(),now=Date.now()
 t.mock.method(Date,'now',()=>now+120001)
 assert.equal((await post({...d,action:'poll'})).status,410)
 fs.writeFileSync('private/audience.json',JSON.stringify({users:[],public:[6]}))
 const legacy=await import('./accounts.mjs?legacy')
 assert.ok(legacy.viewer({headers:{}}).allow('jinyun'))
 assert.equal(legacy.viewer({headers:{}}).allow('cctv1'),false)
})

test('QR and password sessions survive restart, renew independently and respect logout and grants',async t=>{
 const old=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'qk-session-'))
 t.after(()=>{process.chdir(old);fs.rmSync(temp,{recursive:true})})
 process.chdir(temp);fs.mkdirSync('private')
 const origin='https://tv.example',day=86400000
 let now=Date.now(),revision=0
 t.mock.method(Date,'now',()=>now)
 const reload=()=>import('./accounts.mjs?persist'+(++revision))
 let auth=await reload()
 const account={action:'account',name:'livingroom',access:[1]},credentials={name:account.name,password:'temporary test'}
 await auth.changeAudience({...account,...credentials})
 async function post(body,cookie='',route='login'){
  const q=Readable.from([JSON.stringify(body)])
  Object.assign(q,{method:'POST',headers:{cookie,origin,'content-type':'application/json','x-real-ip':'test'}})
  const r={setHeader(k,v){this.header=v;this.cookie=v.split(';')[0]},writeHead(c){this.code=c},end(s){this.body=JSON.parse(s)}}
  await auth[route](q,r,origin)
  assert.equal(r.code,200)
  return r
 }
 const view=(cookie,r)=>auth.viewer({headers:{cookie}},r)
 const phone=await post(credentials)
 assert.match(phone.header,/Secure; HttpOnly; SameSite=Lax; Max-Age=15552000/)
 const {token,proof}= (await post({action:'start'},'','pair')).body
 await post({action:'approve',token},phone.cookie,'pair')
 const tv=await post({action:'poll',token,proof},'','pair')
 const saved=fs.readFileSync('private/audience.json','utf8')
 for(const c of [tv.cookie,phone.cookie])assert.ok(!saved.includes(c.split('=')[1]))
 assert.ok(!saved.includes(credentials.password))
 auth=await reload()
 assert.ok(view(tv.cookie).allow('jade'))
 await auth.changeAudience({...account,access:[2]})
 assert.ok(!view(tv.cookie).allow('jade')&&view(tv.cookie).allow('macau'))
 now+=170*day
 let header
 view(tv.cookie,{setHeader(k,v){header=v}})
 assert.ok(header.startsWith(tv.cookie+';'))
 now+=11*day
 auth=await reload()
 assert.equal(view(phone.cookie).name,'')
 assert.equal(view(tv.cookie).name,account.name)
 const second=await post(credentials)
 await post({logout:true},second.cookie)
 auth=await reload()
 assert.equal(view(second.cookie).name,'')
 assert.equal(view(tv.cookie).name,account.name)
 await auth.changeAudience({action:'revoke',name:account.name})
 auth=await reload()
 assert.equal(view(tv.cookie).name,'')
 const another=await post(credentials)
 await auth.changeAudience({...account,password:'new temporary password'})
 auth=await reload()
 assert.equal(view(another.cookie).name,'')
})
