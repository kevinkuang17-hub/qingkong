import assert from 'node:assert/strict'
import test from 'node:test'
import {mediaKind,synchronized,videoPTS} from './media.mjs'
import {measure,stableChoice,trackProgress,uniqueRoutes} from './monitor.mjs'
import {pace} from './relay.mjs'

const line={url:'https://one.example/live.m3u8',priority:1,until:'2099-01-01'}
function transport(pts){
 const bytes=Buffer.alloc(188*30,255)
 for(let i=0;i<bytes.length;i+=188)bytes.set([71,0,1,16],i)
 bytes.set([71,64,1,16,0,0,1,224,0,0,128,128,5,33+2*Math.floor(pts/2**30),
  (pts>>>22)&255,1+2*((pts>>>15)&127),(pts>>>7)&255,1+2*(pts&127)])
 return bytes
}
test('video timestamps handle skew, missing data and 33 bit rollover',()=>{
 const a=transport(2**33-1000)
 assert.equal(videoPTS(a),2**33-1000)
 assert.equal(synchronized(a,transport(2000)),true)
 assert.equal(synchronized(a,transport(90000)),false)
 assert.equal(synchronized(a,Buffer.alloc(564)),false)
})
test('reject fake successful responses while allowing fragmented MP4 and encrypted TS',()=>{
 for(const text of ['<html>','{"error":','bad gateway','#EXTM3U'])assert.throws(()=>mediaKind(Buffer.from(text.padEnd(1000)),''),/segment/)
 assert.throws(()=>mediaKind(Buffer.from('not available in your area'),''),/region/)
 assert.equal(mediaKind(Buffer.from('0000moof'.padEnd(256)),''),'MP4')
 assert.equal(mediaKind(Buffer.alloc(1024),'#EXT-X-KEY:METHOD=AES-128'),'AES-128')
 assert.equal(mediaKind(transport(10),''),'TS')
})
async function probe(seq,pts,host='edge.example',root=line){
 return measure({...root,origins:['https://'+host]},async u=>{
  if(u.pathname.endsWith('.ts'))return new Response(transport(pts))
  return new Response('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+seq+'\n#EXTINF:5,\nhttps://'+host+'/'+seq+'.ts?key=private')
 })
}
test('changing sequence with repeated media freezes, recovers, signed URLs stay private',async()=>{
 const first=trackProgress(await probe(1,50),null,1000)
 const repeated=trackProgress(await probe(2,50),first,90000)
 assert.equal(repeated.reason,'直播分片重复')
 assert.equal(trackProgress(await probe(3,51),repeated,92000).ok,true)
 assert.doesNotMatch(JSON.stringify(first),/private|edge.example/)
})
test('two separate playlist names sharing one media URL count once including forced switches',async()=>{
 const a={source:line,result:await probe(1,100)}
 const alt={...line,url:'https://two.example/alt.m3u8'}
 const b={source:alt,result:await probe(1,100,'edge.example',alt)}
 const c={source:{...line,url:'https://three.example/live.m3u8'},result:await probe(1,100,'third.example',{...line,url:'https://three.example/live.m3u8'})}
 assert.deepEqual(uniqueRoutes([a,b,c]),[a,c])
 assert.equal(stableChoice([a,b,c],line,true),c)
})
test('same-priority switch requires sustained improvement and meaningful margin',()=>{
 const a={source:line,result:{ok:true,avgMs:1800}}
 const b={source:{...line,url:'https://alt.example/x'},result:{ok:true,avgMs:600,streak:2}}
 assert.equal(stableChoice([a,b],line),a)
 b.result.streak++
 assert.equal(stableChoice([a,b],line),b)
 b.result.avgMs=1450
 assert.equal(stableChoice([a,b],line),a)
})
test('hedging reacts to consecutive slow segments, recovers conservatively',()=>{
 let state=pace(null,0.9)
 assert.equal(state.stressed,false)
 state=pace(state,0.8)
 assert.equal(state.stressed,true)
 for(let i=0;i<3;i++)state=pace(state,0.15)
 assert.equal(state.stressed,true)
 assert.equal(pace(state,0.15).stressed,false)
})
test('explicit CCTV path inconsistent with the requested channel is not contacted',async()=>{
 const bad={...line,channelId:'cctv2',url:'https://tv.example/live/cctv12hd.m3u8'}
 let calls=0
 const result=await measure(bad,async()=>{calls++})
 assert.equal(calls,0)
 assert.equal(result.reason,'上游跳转与频道不符')
})
test('an unaligned standby cannot win just because the working stream is slower',async()=>{
 const {Window}=await import('./relay.mjs')
 const w=new Window('test')
 const b={...line,url:'https://alt.example/live.m3u8'}
 const mk=(origin,seq)=>({origin,seq,duration:4,data:Buffer.alloc(564,71)})
 const key=s=>JSON.stringify([s.url,s.origins,s.rotation,s.autoEdge,s.key,s.own])
 w.append([mk(key(line),1)])
 w.warm=async()=>{}
 w.batch=async s=>{
  if(s===line)await new Promise(resolve=>setTimeout(resolve,610))
  return [mk(key(s),s===line?2:99)]
 }
 await w.update([line,b],()=>true)
 assert.equal(w.rows.at(-1).seq,2)
 w.clear()
})
