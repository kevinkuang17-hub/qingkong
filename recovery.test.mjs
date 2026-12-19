import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {measure,qualify,recover,admissionEntry,backgroundLimit,retryInterval,poll,retryOffline,status,published} from './monitor.mjs'
const until='2099-01-01'
const clips=[0,1,2].map(n=>fs.readFileSync('sample/720'+n+'.ts'))
const playlist=n=>'#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+n+'\n#EXTINF:6,\ns'+n+'.ts'
test('a changing redirect can recover using a recent node during admission',async()=>{
 const line={url:'https://example.org/start.m3u8',until}
 const url='https://example.org/live.m3u8'
 const send=async u=>{
  if(u.pathname.endsWith('.ts'))return new Response(clips[0])
  const r=new Response(playlist(0))
  Object.defineProperty(r,'url',{value:url})
  return r
 }
 const first=qualify(await measure(line,send))
 const prior=admissionEntry(first)
 assert.equal(prior.entry.url,url)
 assert.equal(admissionEntry(first,prior.entry.expires),null)
 let hits=0
 for(const code of [403,404]){
  const next=await recover(line,prior,async u=>{
   if(u.href===line.url)throw Error('HTTP '+code)
   hits++
   return send(u)
  })
  assert.equal(next.ok,code===404)
  assert.equal(hits,code===403?0:2)
 }
 assert.equal(backgroundLimit([first]),0)
 assert.equal(retryInterval({reason:'HTTP 429'}),300000)
 assert.equal(retryInterval({reason:'HTTP 404',failures:2}),180000)
})
test('rotate past four bad routes, qualify the fifth, keep 403 cooldown on offline repair',async t=>{
 const cwd=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'qk-monitor-'))
 t.after(()=>{process.chdir(cwd);fs.rmSync(tmp,{recursive:true})})
 process.chdir(tmp);fs.mkdirSync('private')
 const rows=Array.from({length:7},(_,i)=>({id:i===6?'cctv2':'cctv1',key:'key'+i,priority:1,until,url:'http://host'+i+'.example/test.m3u8'}))
 fs.writeFileSync('private/lines.json',JSON.stringify(rows))
 let now=Date.now(),seq=0
 const attempts=Array(7).fill(0)
 t.mock.method(Date,'now',()=>now)
 t.mock.method(global,'fetch',async()=>{throw Error('no catalog')})
 t.mock.method(http,'get',(u,options,cb)=>{
  const i=Number(u.hostname[4])
  const ts=u.pathname.endsWith('.ts')
  if(!ts)attempts[i]++
  const r=Readable.from([ts?clips[seq]:Buffer.from(playlist(seq))])
  r.statusCode=i===4?200:i===6?403:404;r.headers={}
  cb(r)
  return r
 })
 const step=async()=>{
  await poll()
  await new Promise(resolve=>setImmediate(resolve))
  now+=3100
 }
 await step()
 assert.deepEqual(attempts,[1,1,0,0,0,0,1])
 await step();await step()
 assert.equal(attempts[4],1)
 assert.equal(published('cctv1'),false)
 assert.equal(retryOffline(),true)
 assert.equal(retryOffline(),false)
 for(seq=1;seq<3;seq++){
  now+=12000
  await step()
 }
 assert.equal(published('cctv1'),true)
 assert.equal(attempts[6],1)
 assert.equal(status().channels.find(c=>c.id==='cctv2').state,'offline')
})
test('44 offline stations recover only when their authorized backup starts progressing',async t=>{
 const cwd=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'qk-batch-'))
 t.after(()=>{process.chdir(cwd);fs.rmSync(tmp,{recursive:true})})
 const {ids}=await import('./directory.mjs')
 const monitor=await import('./monitor.mjs?batch')
 process.chdir(tmp);fs.mkdirSync('private')
 const batch=ids.slice(0,44)
 const lines=batch.flatMap((id,i)=>[0,1].map(n=>({id,key:id+'-'+n,priority:n+1,until,url:'http://source'+i+'.example/'+n+'.m3u8'})))
 fs.writeFileSync('private/lines.json',JSON.stringify(lines))
 let now=Date.now(),seq=-1,denied=0
 t.mock.method(Date,'now',()=>now)
 t.mock.method(global,'fetch',async()=>{throw Error('no catalog')})
 t.mock.method(http,'get',(u,opts,cb)=>{
  const ts=u.pathname.endsWith('.ts')
  const r=Readable.from([ts?clips[seq]:Buffer.from(playlist(seq))])
  r.statusCode=u.pathname==='/0.m3u8'?403:seq<0?503:200
  if(r.statusCode===403)denied++
  r.headers={};cb(r);return r
 })
 async function run(){
  await monitor.poll()
  await new Promise(resolve=>setImmediate(resolve))
  now+=12500
 }
 await run()
 assert.equal(monitor.status().channels.filter(c=>c.state==='offline').length,44)
 assert.ok(monitor.retryOffline())
 for(seq=0;seq<3;seq++){
  await run()
  assert.equal(batch.filter(id=>monitor.published(id)).length,seq===2?44:0)
 }
 assert.equal(denied,44)
 assert.equal(monitor.status().channels.filter(c=>c.state==='fallback').length,44)
})
