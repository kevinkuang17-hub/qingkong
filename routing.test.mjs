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
 const send=async url=>url.pathname.endsWith('.ts')?new Response(Buffer.alloc(1880,71)):new Response('#EXTM3U\n#EXTINF:4,\nhttps://cdn.example/seg.ts')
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
  const res=Readable.from([u.pathname.endsWith('.ts')?Buffer.alloc(564,71):Buffer.from('#EXTM3U\n#EXTINF:5,\npart.ts')])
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

test('rotating public IP is limited to the approved protocol, port and channel tree',async()=>{
 const {edgeScope}=await import('./network.mjs')
 const origins=['http://8.8.8.8:81']
 const s={url:'http://tv.example/live/cctv1hd.m3u8',origins,rotation:origins}
 const to=new URL('http://8.8.4.4:81/live/cctv1md.m3u8?key=secret')
 const edge=edgeScope(s,to)
 assert.equal(edge,'http://8.8.4.4:81/live/cctv1md.m3u8')
 assert.equal(permitted({...s,edge},new URL('cctv1md/file.ts',to)),true)
 assert.equal(permitted({...s,edge},new URL('cctv2/file.ts',to)),false)
 assert.equal(permitted({...s,edge,rotation:[]},to),false)
 assert.equal(edgeScope({...s,rotation:undefined},to),undefined)
 for(const bad of ['https://8.8.4.4:81/live/cctv1md.m3u8','http://8.8.4.4:82/live/cctv1md.m3u8','http://8.8.4.4:81/live/cctv10.m3u8','http://8.8.4.4:81/applive/mkt.m3u8'])assert.equal(edgeScope(s,new URL(bad)),undefined)
 assert.throws(()=>edgeScope(s,new URL('http://127.0.0.1:81/live/cctv1md.m3u8')))
})
test('retry recent playback, recover delayed segments and unsupported ranges',async()=>{
 const {recover}=await import('./monitor.mjs')
 let n=0
 const result=await recover(source,true,async(url,options)=>{
  if(!n++)throw Error('HTTP 503')
  if(url.pathname.endsWith('m3u8'))return new Response('#EXTM3U\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts')
  if(url.pathname==='/b.ts')throw Error('HTTP 404')
  if(options.headers?.Range)throw Error('HTTP 416')
  return new Response(Buffer.alloc(564,71))
 })
 assert.equal(result.ok,true)
 assert.equal(n,5)
 assert.match(result.repair,/前一片/)
 let count=0
 assert.equal((await recover(source,true,async()=>{count++;return new Response('the content is not available in your area')})).reason,'上游地区限制')
 assert.equal(count,1)
})

test('approved CCTV directory can rotate safely without a seed, rejects placeholder and wrong channel',async t=>{
 const {matchProviders}=await import('./auto.mjs')
 const {recover}=await import('./monitor.mjs')
 const http=(await import('node:http')).default
 const {Readable}=await import('node:stream')
 const origin='http://8.8.8.8:82',cdn='http://8.8.4.4:81'
 const item={id:'cctv2',url:origin+'/live/cctv2hd.m3u8'}
 const line=(opts={})=>matchProviders([item],{origins:[origin],until,...opts}).cctv2
 const path='/live/cctv2md.m3u8'
 let redirects=[]
 const seen=[]
 t.mock.method(http,'get',(u,opts,cb)=>{
  seen.push(u.pathname)
  const res=Readable.from([u.pathname.endsWith('.ts')?Buffer.alloc(564,71):Buffer.from('#EXTM3U\n#EXTINF:5,\ncctv2md/part.ts')])
  res.statusCode=u.origin===origin?302:200
  res.headers=res.statusCode===302?{location:redirects.shift()||cdn+path}:{}
  cb(res)
  return res
 })
 assert.equal(line({origins:[]}),undefined)
 assert.equal(line({until:'2000-01-01'}),undefined)
 assert.equal((await measure(line({autoEdges:false}))).reason,'CDN 未授权')
 redirects=[cdn+'/applive/mkt.m3u8']
 const good=await recover(line())
 assert.equal(good.ok,true)
 assert.equal(seen.at(-1),'/live/cctv2md/part.ts')
 assert.equal(seen.includes('/applive/mkt.m3u8'),false)
 for(const wrong of ['/live/cctv3hd.m3u8','/applive/mkt.m3u8']){
  redirects=[cdn+wrong]
  assert.equal((await measure(line({cdns:{[origin]:[cdn]}}))).reason,'上游跳转与频道不符')
 }
 redirects=['http://127.0.0.1:81'+path]
 assert.equal((await measure(line())).reason,'禁止访问内网')
 redirects=['http://8.8.4.4:80'+path]
 assert.equal((await measure(line())).reason,'CDN 未授权')
 redirects=[cdn+'/applive/mkt.m3u8']
 const entry={url:cdn+path,edge:cdn+path,expires:Date.now()-5000}
 const restored=await recover(line(),{entry})
 assert.match(restored.repair,/原节点复测通过/)
 assert.ok(!JSON.stringify(restored).includes(cdn))
})
test('duplicate quality URLs only probed once, identify segment timeout',async()=>{
 const master='#EXTM3U\n'+[1080,720,480].map(h=>'#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1920x'+h+'\nsame.m3u8').join('\n')
 let calls=0
 const result=await measure(source,async u=>{
  calls++
  if(u.pathname==='/part.ts')throw new DOMException('timeout','TimeoutError')
  return new Response(u.pathname==='/same.m3u8'?'#EXTM3U\n#EXTINF:4,\npart.ts':master)
 })
 assert.equal(calls,3)
 assert.equal(result.reason,'连接超时')
 assert.equal(result.stage,'视频分片')
})

test('reserve node only survives identical grants and is not used on regional denial',async()=>{
 const {recentEdge,recover}=await import('./monitor.mjs')
 const entry={url:'https://cdn.example/live.m3u8',expires:Date.now()+45000}
 const next={url:'https://next.example/live.m3u8',expires:entry.expires}
 const line={...source,origins:['https://cdn.example','https://next.example']}
 const old={...line,entry}
 assert.equal(recentEdge(old,line,next),entry)
 assert.equal(recentEdge(old,{...line,origins:[]},next),undefined)
 assert.equal(recentEdge(old,line,entry),undefined)
 let requests=0
 const denied=await recover(line,{...old,reserveEdge:next},async()=>{requests++;return new Response('not available in your area')})
 assert.equal(denied.reason,'上游地区限制')
 assert.equal(requests,1)
})

test('routeCost prefers higher quality and penalizes low throughput',async()=>{
 const {routeCost}=await import('./monitor.mjs')
 assert.ok(routeCost({ms:300,preferred:1080,kbps:5000})<routeCost({ms:300,preferred:540,kbps:5000}))
 assert.ok(routeCost({ms:300,kbps:400})>routeCost({ms:300,kbps:3000}))
})

test('anyEdge permits public CDN edges while blocking private IPs, downgrades and exclusions',()=>{
 const autoHttps={url:'https://tv.example/live.m3u8',anyEdge:{excluded:['https://blocked.example']}}
 assert.equal(permitted(autoHttps,new URL('https://cdn-other.example/seg.ts')),true)
 assert.equal(permitted(autoHttps,new URL('http://cdn-other.example/seg.ts')),false)
 assert.equal(permitted(autoHttps,new URL('https://blocked.example/seg.ts')),false)
 assert.equal(permitted(autoHttps,new URL('https://127.0.0.1/seg.ts')),false)
 assert.equal(permitted(autoHttps,new URL('https://10.0.0.1/seg.ts')),false)
})
