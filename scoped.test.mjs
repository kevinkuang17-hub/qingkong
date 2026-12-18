import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import {Readable} from 'node:stream'
import {edgeScope,permitted} from './network.mjs'
import {matchProviders} from './auto.mjs'
import {startMonitor,status,config} from './monitor.mjs'

const until='2099-01-01'
function line(id,url,opts={}){
 return matchProviders([{id,url,directories:['cn']}],{until,directories:['cn'],channelEdges:true,...opts})[id]
}
test('directory delegation is opt-in and constrained to station, port and path',()=>{
 const url='http://8.8.8.8/live/cctv5hd.m3u8',s=line('cctv5',url)
 const to=new URL('http://8.8.4.4:82/live/cctv5md.m3u8?token=example')
 for(const opts of [{channelEdges:false},{directories:[],origins:['http://8.8.8.8']},{excluded:[to.origin]}]){
  assert.equal(edgeScope(line('cctv5',url,opts),to),undefined)
 }
 const edge=edgeScope(s,to)
 assert.equal(edge,to.origin+to.pathname)
 assert.ok(permitted({...s,edge},new URL('cctv5md/segment_1.ts',to)))
 assert.ok(!permitted({...s,edge},new URL('cctv6md/segment_1.ts',to)))
 assert.throws(()=>edgeScope(s,new URL('http://127.0.0.1:82/live/cctv5hd.m3u8')))
 assert.equal(edgeScope(s,new URL('http://8.8.4.4:82/live/cctv15md.m3u8')),undefined)
 assert.ok(edgeScope(line('cctv5','http://8.8.8.8:8181/720p/cctv5.m3u8'),new URL('http://8.8.4.4:88/applive/cctv5.m3u8')))
})
test('HTTPS station endpoint only allows scoped segment requests',()=>{
 const s=line('gdsports','http://tv.example/abc12')
 const to=new URL('https://edge.example/163189/gdty')
 const edge=edgeScope(s,to)
 assert.ok(edge)
 assert.ok(permitted({...s,edge},new URL('/api?h=gdty&u=a-b.c_123',to)))
 for(const p of ['/api?h=mzt&u=a-b.c_123','/api?h=gdty&u=https://other.example','/api?h=gdty&u=a-b.c_123&h=x','/163189/mzt','/admin']){
  assert.ok(!permitted({...s,edge},new URL(p,to)))
 }
 assert.equal(edgeScope(s,new URL('http://edge.example/163189/gdty')),undefined)
 assert.equal(edgeScope(s,new URL('https://edge.example/163189/mzt')),undefined)
})
test('busy channels publish checking immediately and stale probes cannot undo revocation',async t=>{
 const cwd=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-'))
 process.chdir(temp)
 t.after(()=>{process.chdir(cwd);fs.rmSync(temp,{recursive:true,force:true})})
 let tick
 t.mock.method(global,'setInterval',fn=>{tick=fn;return {unref(){}}})
 t.mock.method(global,'fetch',async()=>new Response('#EXTM3U'))
 const pending=[]
 t.mock.method(http,'get',(url,opts,cb)=>{
  const res=Readable.from([url.pathname.endsWith('.ts')?Buffer.alloc(564,71):Buffer.from('#EXTM3U\n#EXTINF:4,\na.ts')])
  res.statusCode=200;res.headers={}
  pending.push(()=>cb(res))
  return res
 })
 const entries=Array.from({length:17},(_,i)=>['cctv'+(i+1),{url:'http://tv.example/'+i+'.m3u8',until}])
 fs.writeFileSync('sources.json',JSON.stringify(Object.fromEntries(entries)))
 startMonitor('http://localhost')
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 await flush()
 assert.equal(pending.length,12)
 assert.equal(status().channels.filter(x=>x.state==='checking').length,17)
 fs.writeFileSync('sources.json','{}')
 await tick()
 for(let n=0;n<4;n++){pending.splice(0).forEach(f=>f());await flush()}
 assert.equal(Object.keys(config).length,0)
 assert.equal(status().channels.filter(x=>x.state==='checking'||x.count).length,0)
})
