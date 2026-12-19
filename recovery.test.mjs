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

test('admission samples one validated edge across rotating redirects and respects a denial',async t=>{
 const {confirmRoute}=await import('./monitor.mjs')
 const line={url:'https://tv.example/start.m3u8',until,origins:['https://edge.example']}
 const edge='https://edge.example/index.m3u8'
 let now=Date.now(),n=0,entries=0,denied=false
 t.mock.method(Date,'now',()=>now)
 const send=async u=>{
  if(u.pathname.endsWith('.ts'))return new Response(clips[n])
  if(u.href===line.url)entries++
  else assert.equal(u.href,edge)
  if(denied)throw Error('HTTP 403')
  const result=new Response(playlist(n))
  Object.defineProperty(result,'url',{value:edge})
  return result
 }
 let history=qualify(await measure(line,send))
 const expires=admissionEntry(history).entry.expires
 now+=12000;n++
 history=qualify(await confirmRoute(line,history,send),history)
 assert.equal(history.reason,'直播稳定性验证 2/3')
 assert.equal(admissionEntry(history).entry.expires,expires)
 denied=true
 assert.equal((await confirmRoute(line,history,send)).reason,'HTTP 403')
 denied=false
 now+=12000;n++
 assert.ok(qualify(await confirmRoute(line,history,send),history).ok)
 assert.equal(entries,1)
 assert.equal((await confirmRoute({...line,until:'2000'},history,send)).reason,'授权到期')
})
test('startup ordering never stores addresses or adds a revoked source',async t=>{
 const {saveOrder,preferredOrder,poolsById}=await import('./monitor.mjs?order')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tv-order-'))
 t.after(()=>fs.rmSync(dir,{recursive:true}))
 const now=Date.now(),file=path.join(dir,'routes')
 const lines=Array.from({length:10},(_,n)=>({priority:3,key:'directory',url:'https://host'+n+'.example/index.m3u8?token=private',until,confirmedAt:now}))
 poolsById.set('jade',{ready:[lines[9],lines[8]]})
 saveOrder(file,now)
 const raw=fs.readFileSync(file,'utf8'),info=JSON.parse(raw).jade
 assert.doesNotMatch(raw,/https|token|private|example/)
 assert.equal(preferredOrder('jade',lines,info,now)[0],lines[9])
 assert.equal(preferredOrder('jade',lines.slice(0,9),info,now)[0],lines[8])
 assert.equal(preferredOrder('jade',lines,info,now+86400000)[0],lines[0])
 assert.equal(preferredOrder('pearl',lines,info,now)[0],lines[0])
})
test('a timed out live tail uses the actual prior sequence, without counting it twice',async()=>{
 const line={url:'https://tv.example/index.m3u8',until}
 let seq=0,missing=true,requests=0
 const send=async u=>{
  if(u.pathname.endsWith('m3u8'))return new Response(playlist(seq).replace('s'+seq+'.ts','a.ts\n#EXTINF:6,\nb.ts'))
  requests++
  if(u.pathname==='/b.ts'&&missing)throw new DOMException('timeout','TimeoutError')
  return new Response(clips[seq])
 }
 const first=await measure(line,send)
 assert.equal(requests,2)
 assert.match(first.repair,/前一片/)
 const a=qualify(first,null,0)
 missing=false
 const b=qualify(await measure(line,send),a,12000)
 assert.equal(b.reason,'直播稳定性验证 1/3')
 seq++;missing=true
 const c=qualify(await measure(line,send),b,24000)
 assert.equal(c.reason,'直播稳定性验证 1/3')
 seq++
 const d=qualify(await measure(line,send),c,36000)
 assert.equal(d.reason,'直播稳定性验证 2/3')
})
