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
 const pending=[],hosts=[]
 t.mock.method(http,'get',(url,opts,cb)=>{
  const res=Readable.from([url.pathname.endsWith('.ts')?Buffer.alloc(564,71):Buffer.from('#EXTM3U\n#EXTINF:4,\na.ts')])
  res.statusCode=200;res.headers={}
  hosts.push(url.hostname)
  pending.push(()=>cb(res))
  return res
 })
 const entries=Array.from({length:17},(_,i)=>['cctv'+(i+1),{url:'http://tv.example/'+i+'.m3u8',until}])
 // Six expired links before the last channel must not hide its independent host.
 entries[16][1]=[...Array.from({length:6},(_,i)=>({url:'http://expired.example/'+i,until:'2001-01-01'})),{url:'http://other.example/live.m3u8',until}]
 fs.writeFileSync('sources.json',JSON.stringify(Object.fromEntries(entries)))
 startMonitor('http://localhost')
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 await flush()
 assert.equal(pending.length,12)
 assert.equal(hosts[1],'other.example')
 assert.ok(!hosts.includes('expired.example'))
 assert.equal(status().channels.filter(x=>x.state==='checking').length,17)
 fs.writeFileSync('sources.json','{}')
 await tick()
 for(let n=0;n<4;n++){pending.splice(0).forEach(f=>f());await flush()}
 assert.equal(Object.keys(config).length,0)
 assert.equal(status().channels.filter(x=>x.state==='checking'||x.count).length,0)
})

test('regional redirects must match authorized directory, channel code and delivery port',()=>{
 const url='http://8.8.8.8/live/gdwshd.m3u8'
 const to=new URL('http://8.8.4.4:88/applive/gdws.m3u8?key=example')
 const s=line('gdtv',url,{regionalEdges:true,channelEdges:false})
 const edge=edgeScope(s,to)
 assert.equal(edge,to.origin+to.pathname)
 assert.ok(permitted({...s,edge},new URL('gdws/segment_42.ts',to)))
 assert.ok(!permitted({...s,edge},new URL('szws/segment_42.ts',to)))
 assert.equal(edgeScope(line('gdtv',url),to),undefined)
 assert.equal(edgeScope(s,new URL('/applive/szws.m3u8',to)),undefined)
 assert.equal(edgeScope(s,new URL('http://8.8.4.4:90/applive/gdws.m3u8')),undefined)
 assert.equal(edgeScope(line('gdtv',url,{regionalEdges:true,excluded:[to.origin]}),to),undefined)
 assert.throws(()=>edgeScope(s,new URL('http://10.0.0.1:88/applive/gdws.m3u8')))
})

test('subscription search reaches line seven and timeouts get periodic full probes',async()=>{
 const {probeBudget,probeWindow}=await import('./monitor.mjs')
 const {parse}=await import('./sources.mjs')
 const urls=Array.from({length:9},(_,i)=>'https://tv.example/'+i+'.m3u8')
 const {out}=parse(JSON.stringify({gdtv:urls}),until,['https://tv.example'],true)
 const lines=[out.gdtv,...out.gdtv.alternates].map(s=>({...s,key:'list1',fromList:true}))
 const local={key:'local',url:'https://tv.example/local.m3u8'}
 const timeout={reason:'连接超时',failures:1,checked:Date.now()}
 const chosen=probeWindow([local,...lines],null,s=>lines.indexOf(s)<6?timeout:null)
 assert.ok(chosen.includes(lines[6])&&chosen.includes(local))
 assert.equal(probeBudget(timeout,true,false),4500)
 assert.equal(probeBudget({...timeout,failures:2},true,false),12000)
 assert.equal(probeBudget(timeout,false,false),12000)
 assert.equal(probeBudget(timeout,true,true),12000)
})

test('scoped HTTPS migration and bandwidth-only master play through relay',async t=>{
 const {request,stationPlaylist}=await import('./network.mjs')
 const {default:https}=await import('node:https')
 const {Window}=await import('./relay.mjs')
 const {measure}=await import('./monitor.mjs')
 const s=line('jade','http://tv.example/abc12')
 const path='/163189/fct',master='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=8000000\nhttps://video.example'+path
 const seen=[]
 function get(url,opts,cb){
  seen.push(url.href)
  const location={'tv.example':'https://first.example'+path,'first.example':'http://next.example'+path}[url.hostname]
  const payload=url.hostname==='next.example'?master:url.pathname===path?
   '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:21\n'+[21,22,23].map(n=>'#EXTINF:4,\n/api/fct/'+n).join('\n'):Buffer.alloc(188*6,71)
  const res=Readable.from([Buffer.from(payload)])
  res.statusCode=location?302:200
  res.headers=location?{location}:{}
  queueMicrotask(()=>cb(res))
  return res
 }
 t.mock.method(http,'get',get)
 t.mock.method(https,'get',get)
 assert.equal((await measure(s)).ok,true)
 const w=new Window('jade')
 await w.update([s],()=>true,request)
 assert.ok(w.rows.length)
 assert.ok(seen.includes('https://video.example/api/fct/23'))
 assert.ok(!seen.some(x=>x.startsWith('http://next.')))
 for(const excluded of ['http://next.example','https://next.example','https://video.example']){
  assert.equal((await measure(line('jade',s.url,{excluded:[excluded]}))).ok,false)
 }
 const base=new URL('https://next.example'+path),policy={...s,edge:base.href}
 for(const change of ['/163189/mzt','/163189/fct?x=1','/other']){
  assert.equal(stationPlaylist(policy,base,master.replace(path,change)),policy)
 }
 assert.ok(!permitted(policy,new URL('/api/mzt/123',base)))
 assert.ok(!permitted(policy,new URL('/api/fct/123?url=other',base)))
})

test('one timed-out route recovers sooner, restrictions retain backoff',async()=>{
 const {probeDelay}=await import('./monitor.mjs')
 assert.equal(probeDelay({reason:'连接超时',failures:8},true),45000)
 assert.equal(probeDelay({reason:'HTTP 403',failures:8},true),300000)
 const {catalog}=await import('./auto.mjs')
 const ids=new Set()
 assert.equal(catalog('#EXTM3U\n#EXTINF:-1,广东影视\nhttp://tv.example/udp/224.0.0.1:1234',true,ids).length,0)
 assert.ok(ids.has('gdmovie'))
})

test('ended playlists cannot displace a live backup even with readable segments',async()=>{
 const {measure}=await import('./monitor.mjs')
 const source=line('macau','http://tv.example/abc12',{regionalEdges:true})
 const result=await measure(source,async()=>new Response('#EXTM3U\n#EXTINF:4,\npart.ts\n#EXT-X-ENDLIST\n'))
 assert.equal(result.ok,false)
 assert.equal(result.reason,'直播已结束')
})

test('supplementary directory has a separate grant and excludes private and signed links',async()=>{
 const {discover,candidates,matchProviders}=await import('./auto.mjs?extra328')
 await discover(async url=>{
  if(!url.endsWith('/ipv6.m3u'))throw Error()
  return '#EXTM3U\n'+['https://new.example/news.m3u8','http://127.0.0.1/a.m3u8','https://new.example/live.m3u8?token=secret'].map(u=>'#EXTINF:-1,广东新闻\n'+u).join('\n')
 })
 const rows=candidates()
 assert.equal(rows.length,1)
 const rule={until:'2099-01-01',directories:['localtv']}
 assert.deepEqual(matchProviders(rows,rule),{})
 rule.directories=['regionalExtra']
 assert.equal(matchProviders(rows,rule).gdnews.url,rows[0].url)
})
