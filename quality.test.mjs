import {test} from 'node:test'
import assert from 'node:assert/strict'
import {variants,master,corresponding,rendition,release} from './quality.mjs'
import {choose,measure} from './monitor.mjs'
import {Window} from './relay.mjs'

const line={url:'https://tv.example/master.m3u8',priority:1,until:'2099-01-01'}
const body='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080\nhigh.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2200000,RESOLUTION=1280x720\nlow.m3u8\n'
const media='#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:44\n#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:00Z\n#EXTINF:4,\npart.ts'
test('report real variants, block third party hosts and preserve subtitles on manual selection',()=>{
 const tags=body+'#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160\nhttps://invalid.example/other.m3u8'
 const levels=variants(tags,new URL(line.url),line)
 assert.deepEqual(levels.map(x=>x.height),[1080,720])
 const text=master('cctv1',levels,true)
 assert.match(text,/quality\/cctv1\/1080.m3u8/)
 assert.match(text,/quality\/cctv1\/720.m3u8/)
 assert.match(text,/SUBTITLES="zh"/)
 assert.doesNotMatch(text,/example|2160/)
 assert.equal(master('cctv1',[],false),undefined)
 assert.match(master('cctv1',[levels[1]],true,true),/1280x720/)
})
test('failure of the first variant does not mark the whole provider offline',async()=>{
 const send=async u=>{
  if(u.pathname==='/high.m3u8')throw Error('HTTP 503')
  return new Response(u.pathname==='/master.m3u8'?body:u.pathname==='/low.m3u8'?media:Buffer.alloc(564,71))
 }
 const result=await measure(line,send)
 assert.equal(result.ok,true)
 assert.equal(result.preferred,720)
 const w=new Window('cctv1')
 await w.update([{...line,preferred:result.preferred}],()=>true,send)
 assert.equal(w.rows.at(-1).baseLevel.height,720)
 assert.match(w.manifest(false,720),/\/720.ts/)
 assert.equal(w.manifest(false,720).replace('/720.ts','.ts'),w.manifest())
 w.clear()
})
test('never splice another point in time, share conversion jobs and keep baseline on errors',async()=>{
 const old={date:5000,duration:4,seq:10}
 assert.equal(corresponding(old,[{...old,date:9500}]),undefined)
 assert.equal(corresponding(old,[{...old,seq:50}]).seq,50)
 const native=variants(body,new URL(line.url),line)
 const part={key:'test',native,baseLevel:native[0],data:Buffer.from('base')}
 let pulls=0
 const read=async()=>{pulls++;return Buffer.from('low')}
 const results=await Promise.all([rendition(part,720,read),rendition(part,720,read)])
 assert.equal(pulls,1)
 assert.equal(results[1].toString(),'low')
 release(part)
 const status=await rendition(part,720,async()=>{throw Error()})
 assert.equal(status,part.data)
 release(part)
})
test('consistent performance beats a briefly fast but unreliable feed',()=>{
 const flaky={source:line,result:{ok:true,ms:200,penalty:2}}
 const steady={source:line,result:{ok:true,ms:800,penalty:0}}
 assert.equal(choose([flaky,steady]),steady)
})
test('a broken segment is replaced with aligned media from the same provider',async()=>{
 const w=new Window('cctv2')
 const send=async u=>{
  if(u.pathname==='/master.m3u8')return new Response(body)
  if(u.pathname==='/high.m3u8')return new Response(media.replace('part.ts','bad.ts'))
  if(u.pathname==='/low.m3u8')return new Response(media)
  if(u.pathname==='/bad.ts')throw Error('HTTP 503')
  return new Response(Buffer.alloc(564,71))
 }
 await w.update([line],()=>true,send)
 assert.equal(w.rows[0].baseLevel.height,720)
 w.clear()
})
test('same-resolution backup precedes downgrade and only one menu item per height is published',async()=>{
 const {ladder}=await import('./quality.mjs')
 const mirror=body.replace('high.m3u8','high.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1920x1080\nbackup.m3u8?token=private')
 const seen=[]
 const send=async u=>{
  seen.push(u.pathname)
  if(u.pathname==='/high.m3u8')throw Error('HTTP 503')
  if(u.pathname==='/master.m3u8')return new Response(mirror)
  return new Response(u.pathname.endsWith('.m3u8')?media:Buffer.alloc(564,71))
 }
 const status=await measure(line,send)
 assert.equal(status.preferred,1080)
 assert.match(status.repair,/同画质/)
 assert.doesNotMatch(JSON.stringify(status),/private/)
 assert.deepEqual(seen,['/master.m3u8','/high.m3u8','/backup.m3u8','/part.ts'])
 const w=new Window('cctv1')
 await w.update([line],()=>true,send)
 assert.equal(w.rows[0].baseLevel.url.pathname,'/backup.m3u8')
 assert.deepEqual((await ladder(w.rows[0])).map(x=>x.height),[720,1080])
 w.clear()
 seen.length=0
 const w2=new Window('cctv2')
 await w2.update([{...line,variant:'https://tv.example/backup.m3u8?token=private'}],()=>true,send)
 assert.ok(!seen.includes('/high.m3u8'))
 w2.clear()
})
test('a missing HD segment uses the other HD host only at the same presentation time',async()=>{
 const mirror=body.replace('high.m3u8','high.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1920x1080\nbackup.m3u8')
 const send=async u=>{
  if(u.pathname==='/master.m3u8')return new Response(mirror)
  if(u.pathname==='/high.m3u8')return new Response(media.replace('part.ts','missing.ts'))
  if(u.pathname==='/missing.ts')throw Error('HTTP 404')
  if(u.pathname==='/backup.m3u8')return new Response(media)
  assert.equal(u.pathname,'/part.ts')
  return new Response(Buffer.alloc(564,71))
 }
 const w=new Window('cctv1')
 await w.update([line],()=>true,send)
 assert.equal(w.rows[0].baseLevel.height,1080)
 assert.equal(w.rows[0].baseLevel.url.pathname,'/backup.m3u8')
 w.clear()
})
test('HTTP 200 error page switches playlists but an explicit region denial does not',async()=>{
 for(const region of [false,true]){
  const w=new Window('cctv1')
  let lower=false
  const send=async u=>{
   if(u.pathname==='/master.m3u8')return new Response(body)
   if(u.pathname==='/high.m3u8')return new Response(region?'not available in your area':'<html>maintenance</html>')
   lower=true
   return new Response(u.pathname.endsWith('m3u8')?media:Buffer.alloc(564,71))
  }
  if(region)await assert.rejects(w.update([line],()=>true,send),/region/)
  else await w.update([line],()=>true,send)
  assert.equal(lower,!region)
  w.clear()
 }
})

test('HEVC uses only compatible output sizes and never returns HEVC under a failed AVC rendition',async t=>{
 const fs=(await import('node:fs')).default
 const {ladder}=await import('./quality.mjs')
 const exists=fs.existsSync
 t.mock.method(fs,'existsSync',p=>p==='private/hd.enabled'||exists(p))
 t.mock.method(globalThis,'fetch',async url=>url.endsWith('/probe')?
  Response.json({codec_name:'hevc',height:2160,width:3840}):new Response(null,{status:503}))
 const part={key:'test-hevc',data:Buffer.alloc(564,71),baseLevel:{height:2160,avc:false}}
 const levels=await ladder(part)
 assert.deepEqual(levels.map(l=>l.height),[360,540,720,1080])
 assert.ok(levels.every(l=>l.compat))
 assert.equal(await rendition(part,720,null,true),null)
 release(part)
})

test('a buffered AVC 720p origin is advertised first, retaining adaptive alternatives',async t=>{
 const fs=(await import('node:fs')).default
 const {ladder}=await import('./quality.mjs')
 const exists=fs.existsSync
 t.mock.method(fs,'existsSync',p=>p==='private/hd.enabled'||exists(p))
 t.mock.method(globalThis,'fetch',async()=>Response.json({codec_name:'h264',audio:'aac',height:720,width:1280}))
 const levels=await ladder({data:Buffer.alloc(564,71),origin:'private'})
 const list=master('cctv1',levels,false)
 assert.ok(list.indexOf('/720.m3u8')<list.indexOf('/360.m3u8'))
 assert.equal(levels.filter(x=>x.direct).length,1)
 assert.doesNotMatch(list,/private/)
})

test('mobile MP2 audio repair retains the source AVC resolution',async t=>{
 const fs=(await import('node:fs')).default
 const {ladder}=await import('./quality.mjs')
 const exists=fs.existsSync
 t.mock.method(fs,'existsSync',p=>p==='private/hd.enabled'||exists(p))
 t.mock.method(globalThis,'fetch',async()=>Response.json({codec_name:'h264',height:720,width:1280,audio:'mp2'}))
 const levels=await ladder({data:Buffer.alloc(564,71)})
 assert.deepEqual(levels.filter(l=>l.audioOnly).map(l=>l.height),[720])
 assert.ok(levels.every(l=>l.compat))
})
