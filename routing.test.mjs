import {test} from 'node:test'
import assert from 'node:assert/strict'
import {external,permitted} from './network.mjs'
import {validate} from './management.mjs'
import {measure,choose} from './monitor.mjs'
const until='2099-01-01',source={id:'gdsports',priority:1,url:'http://tv.example/a.m3u8',origins:['https://cdn.example'],until}
test('block private addresses and implicit CDN access',()=>{
 for(const url of ['http://127.1','http://[::1]','http://169.254.169.254','https://10.1.1.1','https://user@tv.example','file:///tmp']){
  assert.throws(()=>external(url))
 }
 assert.equal(permitted(source,new URL('http://cdn.example/foo')),false)
 assert.equal(permitted(source,new URL('https://cdn.example/foo')),true)
 assert.equal(validate(source).url,source.url)
 assert.throws(()=>validate({...source,id:'subscription'}))
})
test('probe HTTP channel with HTTPS CDN and report failure reason',async()=>{
 const send=async url=>url.pathname.endsWith('.ts')?new Response(new Uint8Array(1880)):new Response('#EXTM3U\n#EXTINF:4,\nhttps://cdn.example/seg.ts')
 const result=await measure(source,send)
 assert.ok(result.ok&&result.kbps>0)
 assert.equal((await measure({...source,origins:[]},send)).reason,'CDN 未授权')
 assert.equal((await measure(source,async()=>new Response('denied'))).reason,'无效 HLS 清单')
})
test('primary, failover, recovery, fastest peer and expiry',()=>{
 const lines=[{source,result:{ok:true,ms:90}},{source:{...source,priority:2},result:{ok:true,ms:10}}]
 assert.equal(choose(lines),lines[0])
 lines[0].result.ok=false
 assert.equal(choose(lines),lines[1])
 lines[0].result.ok=true
 assert.equal(choose(lines),lines[0])
 lines[1].source.priority=1
 assert.equal(choose(lines),lines[1])
 lines[1].source.until='2020-01-01'
 assert.equal(choose(lines),lines[0])
})

test('media redirects require provider-specific approval and resolve relative segments from final playlist',async t=>{
 const http=(await import('node:http')).default
 const {Readable}=await import('node:stream')
 const {matchProviders}=await import('./auto.mjs')
 const origin=new URL(source.url).origin
 const items=[{id:'cctv2',url:source.url},{id:'cctv3',url:origin+'/b.m3u8'}]
 const media='http://media.example'
 const approved=matchProviders(items,{origins:[origin],until,cdns:{[origin]:[media]}})
 const seen=[]
 let location=media+'/live/index.m3u8?key=private'
 t.mock.method(http,'get',(u,opts,cb)=>{
  seen.push(u.pathname)
  const res=Readable.from([u.pathname.endsWith('.ts')?Buffer.alloc(188):Buffer.from('#EXTM3U\n#EXTINF:5,\npart.ts')])
  res.statusCode=u.origin===origin?302:200
  res.headers=res.statusCode===302?{location}:{}
  cb(res)
  return res
 })
 const denied=await measure(source)
 assert.equal(denied.needed,media)
 assert.equal(denied.provider,origin)
 assert.deepEqual(seen,['/a.m3u8'])
 for(const s of Object.values(approved)){
  assert.equal((await measure(s)).ok,true)
  assert.equal(seen.at(-1),'/live/part.ts')
 }
 location='http://127.0.0.1/blocked'
 assert.equal((await measure(approved.cctv2)).reason,'禁止访问内网')
 location='/loop'
 assert.equal((await measure(approved.cctv3)).reason,'重定向次数过多')
})
