import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog} from './auto.mjs'
import {identify,matchMeta} from './sources.mjs'
import {hostHealth,measure} from './monitor.mjs'
import {contradicts,edgeScope,permitted,stationPlaylist} from './network.mjs'
import {ids} from './directory.mjs'
import fs from 'node:fs'

test('local names, exact aliases and ingest whitelist match the channel directory',()=>{
 for(const [name,id] of Object.entries({'江門綜合 HD':'jmnews','汕頭經濟':'stecon','佛山新闻综合':'fsnews','廣西國際':'gxworld','廈門衛視':'xiamen','湖南娛樂':'hnent','贛州新聞':'gannews','廣州南國都市':'gzmetro'}))assert.equal(identify(name),id)
 assert.equal(matchMeta('#EXTINF:-1 tvg-name="汕头综合",汕头经济'),undefined)
 const ingest=fs.readFileSync('ingest.sh','utf8').split('\n').find(l=>l.startsWith(' cctv1|'))
 assert.deepEqual(ingest.trim().split(')')[0].split('|'),ids)
})
test('regional alias must pass the HLS and segment checks, with no arbitrary script or token',async()=>{
 const entries=catalog('#EXTM3U\n'+['station-3.ctv','channel.php','station-2.ctv?key=x','nested/test.ctv'].map(path=>'#EXTINF:-1,江门综合\nhttps://tv.example/'+path).join('\n'),true)
 assert.equal(entries.length,1)
 assert.equal(entries[0].id,'jmnews')
 assert.equal((await measure(entries[0],async()=>new Response('<html>offline</html>'))).ok,false)
})
test('station code protects trusted and dynamically delegated redirects',()=>{
 const to=new URL('http://8.8.4.4:82/live/gxxw.m3u8')
 const s={url:'http://8.8.8.8/live/gxxw.m3u8',channelEdge:{regional:true,id:'gxnews',excluded:[]}}
 assert.ok(edgeScope(s,to))
 assert.equal(contradicts('gxnews',to),false)
 assert.equal(contradicts('gxworld',to),true)
 assert.equal(contradicts('southeast',new URL('/applive/mkt.m3u8',to)),true)
 assert.equal(edgeScope(s,new URL('/live/gxgj.m3u8',to)),undefined)
})
test('mirrored single variant grants only its original station, hashed CDN and numbered parts',()=>{
 const root=new URL('https://tv.example/nnlive/YSYL_244.m3u8')
 const edge='https://'+'a'.repeat(32)+'.livehwc4.com'
 const target=edge+'/tv.example/nnlive/YSYL_244.m3u8'
 const master='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2300000\n'+target+'?sub_m3u8=1'
 const s={url:root.href,channelEdge:{regional:true,id:'nnfilm',excluded:[]}}
 const policy=stationPlaylist(s,root,master)
 assert.equal(policy.edge,target)
 assert.ok(permitted(policy,new URL(target.replace('.m3u8','_323.ts?vhost=tv.example'))))
 for(const bad of ['_324.ts?url=https://other.example','_32.ts?vhost=other.example','_other.ts','/a.ts']){
  assert.ok(!permitted(policy,new URL(target.replace('.m3u8',bad))))
 }
 for(const m of [master.replace('https:','http:'),master.replace('244','233'),master.replace('tv.example','other.example'),master+'\n'+target]){
  assert.equal(stationPlaylist(s,root,m),s)
 }
 for(const override of [{excluded:[edge]},{regional:false},{id:'jade'}]){
  const off={...s,channelEdge:{...s.channelEdge,...override}}
  assert.equal(stationPlaylist(off,root,master),off)
 }
})
test('Fuzhou secure upgrade cannot change station, hostname or segment type',()=>{
 const root='http://tv.example/video/s10001-fztv-3/index.m3u8'
 const s={url:root,channelEdge:{id:'fzlife',regional:true,excluded:[]}}
 const next=new URL(root.replace('http:','https:'))
 const edge=edgeScope(s,next)
 assert.ok(edge)
 const segment='20260311/ts/2314/1797644694666@[duration].ts'
 assert.ok(permitted({...s,edge},new URL(segment,next)))
 for(const dest of [next.href.replace('-3/','-4/'),next.href.replace('tv.example','another.example'),next.href+'?secret=1']){
  assert.equal(edgeScope(s,new URL(dest)),undefined)
 }
 assert.ok(!permitted({...s,edge},new URL('../s10001-fztv-4/'+segment,next)))
})
test('shared entry timeouts reduce background work until recovery, without penalizing segment errors',()=>{
 const health=hostHealth()
 const timeout={stage:'入口清单',reason:'连接超时'}
 health.note('a','stnews',timeout,100)
 health.note('a','stnews',timeout,150)
 health.note('a','fsnews',{...timeout,stage:'视频分片'},170)
 assert.equal(health.slow('a',180),false)
 health.note('a','jmnews',timeout,190)
 assert.equal(health.slow('a',200),true)
 assert.equal(health.slow('b',200),false)
 assert.equal(health.slow('a',30191),false)
 health.note('a','fsnews',timeout,30200)
 health.note('a','fsnews',{ok:true},30250)
 assert.equal(health.slow('a',30300),false)
 // Three distinct channels failing at segment stage also mark the host slow.
 const segTimeout={stage:'视频分片',reason:'连接超时'}
 health.note('seg','c1',segTimeout,100)
 health.note('seg','c2',segTimeout,150)
 assert.equal(health.slow('seg',160),false)
 health.note('seg','c3',segTimeout,200)
 assert.equal(health.slow('seg',210),true)
})

test('a shared outage yields to an independent host, without delaying live checks',async()=>{
 const {probeOrder}=await import('./monitor.mjs')
 const health=hostHealth()
 const failure={stage:'入口清单',reason:'HTTP 503'}
 for(const id of ['info','macau'])health.note('a.example',id,failure)
 const [a,b,c,d,e]=['a','a','b','b','c'].map((h,i)=>({url:'https://'+h+'.example/'+i}))
 assert.deepEqual(probeOrder([a,b,c,d,e],null,x=>x===e?{checked:50}:null,health),[c,e,d,a,b])
 assert.deepEqual(probeOrder([a,b,c,d,e],b,x=>x===a?{pending:true}:null,health),[b,a,c,e,d])
})
