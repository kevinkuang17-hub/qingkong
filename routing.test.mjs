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
