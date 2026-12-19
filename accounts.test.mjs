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
