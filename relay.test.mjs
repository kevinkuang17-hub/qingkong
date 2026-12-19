import test from 'node:test'
import assert from 'node:assert/strict'
import {align,Window,parseMedia,vtt,bufferPart} from './relay.mjs'
import {identify} from './sources.mjs'
import {globalCatalog} from './auto.mjs'
const line=host=>({url:'https://'+host+'.example/index.m3u8',until:'2099-01-01'})
const a=line('a'),b=line('b')
const content=n=>'#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+n+'\n'+[0,1,2].map(i=>'#EXTINF:5,\n'+(n+i)+'.ts').join('\n')
test('primary failure, independent sequence on standby and retained authorized segments',async()=>{
 let failed=false,sequence=1000
 const send=async u=>{
  if(u.hostname==='a.example'&&failed)throw Error('offline')
  if(u.pathname.endsWith('.m3u8'))return new Response(content(u.hostname==='b.example'?sequence:20))
  return new Response(Buffer.alloc(188*3,71))
 }
 const w=new Window('gdnews')
 const next=()=>{w.lastCheck=0;return w.update([a,b],()=>true,send)}
 await next()
 const old=w.manifest().trim().split('\n').at(-1)
 failed=true
 await next()
 assert.equal(w.rows.length,4)
 assert.deepEqual(w.rows.map(r=>r.number),[0,1,2,3])
 assert.match(w.manifest(),/#EXT-X-DISCONTINUITY\n/)
 assert.doesNotMatch(w.manifest(),/example/)
 const pools=new Map([['gdnews',{allowed:[a,b]}]])
 let status
 const response={setHeader(){},end(data){if(data)status=200},writeHead(n){status=n;return this}}
 await bufferPart(old,pools,()=>true,response)
 assert.equal(status,200)
 await bufferPart(old,pools,()=>false,response)
 assert.equal(status,404)
 pools.get('gdnews').allowed=[b]
 await bufferPart(old,pools,()=>true,response)
 assert.equal(status,404)
 for(let i=0;i<10;i++){sequence++;await next()}
 assert.match(w.manifest(),/#EXT-X-DISCONTINUITY-SEQUENCE:1/)
 assert.equal(w.rows.length,9)
 w.clear()
})
test('keep incompatible formats on native proxy and reject unauthorized media URLs',async()=>{
 for(const tag of ['KEY','MAP','BYTERANGE','ENDLIST'])assert.throws(()=>parseMedia(content(0)+'#EXT-X-'+tag,a.url))
 await assert.rejects(new Window('a').batch(a,async()=>new Response(content(0).replace('0.ts','https://other.example/0.ts'))),/cdn/)
})
test('Guangdong aliases and exact English feed',()=>{
 for(const label of ['广东新闻频道','廣東新聞 HD','GuangdongNewsChannel.cn@HD','GDTV 新闻','广东新闻台'])assert.equal(identify(label),'gdnews')
 const items=['Arabic','English'].map(feed=>({channel:'DW.de',url:a.url,feed,labels:[]}))
 assert.equal(globalCatalog(JSON.stringify(items)).length,1)
})
test('subtitle PTS map and cue bounds',()=>{
 const text=vtt({pts:90000,cues:[[0.1,9,'天气预报']]},5)
 assert.match(text,/MPEGTS:90000/)
 assert.match(text,/00:00:00.100 --> 00:00:05.000\n天气预报/)
 assert.equal(vtt(null,4),'WEBVTT\n\n')
})
test('program dates select the next frame window even when backup is 40s ahead',()=>{
 const row=n=>({date:n*5000,duration:5,seq:n})
 const history=[row(9),row(10)]
 assert.equal(align(history,Array.from({length:12},(_,n)=>row(n+7)))[0].seq,11)
 assert.deepEqual(align(history,[row(7),row(8)]),[])
 assert.deepEqual(align([{hash:'a'},{hash:'b'}],[{hash:'a'},{hash:'b'},{hash:'c'},{hash:'d'}]),[{hash:'c'},{hash:'d'}])
})
test('short single-feed outage reuses the current playlist and catches up in sequence',async()=>{
 const win=new Window('gdnews')
 const send=async u=>u.pathname.endsWith('m3u8')?new Response(content(n)):new Response(Buffer.alloc(188*3,71))
 let n=40
 await win.update([a],()=>true,send)
 const before=win.manifest()
 win.lastCheck=0
 await assert.rejects(win.update([a],()=>true,async()=>{throw Error('timeout')}))
 assert.equal(win.manifest(),before)
 n=42
 await win.update([a],()=>true,send)
 assert.deepEqual(win.rows.map(r=>r.seq),[40,41,42,43,44])
 win.clear()
})

test('single origin releases real reserve on a clock, never repeats or holds recovery',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000})
 const w=new Window('gdnews')
 const playlist=n=>'#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+n+'\n'+Array.from({length:8},(_,i)=>'#EXTINF:5,\n'+(n+i)+'.ts').join('\n')
 let seq=20
 const send=async u=>new Response(u.pathname.endsWith('m3u8')?playlist(seq):Buffer.alloc(564,71))
 await w.update([a],()=>true,send)
 assert.equal(w.hold,15000)
 assert.deepEqual(w.published().map(x=>x.seq),[20,21,22,23,24])
 for(const expected of [25,26,27,27,27]){
  t.mock.timers.tick(5000)
  await assert.rejects(w.update([a],()=>true,async()=>{throw Error('offline')}))
  assert.equal(w.published().at(-1).seq,expected)
 }
 seq=21
 await w.update([a],()=>true,send)
 assert.equal(w.published().at(-1).seq,28)
 w.clear()
})
test('single source can use a previously verified delivery node, never after expiry',async()=>{
 const w=new Window('gdnews')
 const origin='https://other.example'
 const line={...a,origins:[origin],reserveEdge:{url:origin+'/list.m3u8',expires:Date.now()+30000}}
 const send=async u=>{
  if(u.origin!==origin)throw Error('timeout')
  return new Response(u.pathname.endsWith('m3u8')?content(40):Buffer.alloc(564,71))
 }
 await w.update([line],()=>true,send)
 assert.ok(w.edgeRecoveredAt)
 line.reserveEdge.expires=0
 w.lastCheck=0
 await assert.rejects(w.update([line],()=>true,send),/timeout/)
 w.clear()
})
test('recover a sequence reset only with newer timestamps and keep valid prefix',async()=>{
 const w=new Window('gdnews')
 let n=100,date=0
 const send=async u=>{
  if(u.pathname==='/2.ts')throw Error('HTTP 503')
  return new Response(u.pathname.endsWith('m3u8')?content(n).replace('#EXTINF:','#EXT-X-PROGRAM-DATE-TIME:'+new Date(date).toISOString()+'\n#EXTINF:'):Buffer.alloc(564,71))
 }
 await w.update([a],()=>true,send)
 n=0;w.lastCheck=0
 await w.update([a],()=>true,send)
 assert.equal(w.rows.at(-1).seq,102)
 date=15000;w.lastCheck=0
 await w.update([a],()=>true,send)
 assert.deepEqual(w.rows.map(x=>x.seq),[100,101,102,0,1])
 assert.equal(w.rows[3].disc,true)
 w.clear()
})
test('retry one missing segment before continuing at a marked gap',async()=>{
 const w=new Window('gdnews')
 let n=20
 const send=async u=>{
  if(u.pathname==='/23.ts')throw Error('HTTP 404')
  return new Response(u.pathname.endsWith('m3u8')?content(n):Buffer.alloc(564,71))
 }
 await w.update([a],()=>true,send)
 n=22;w.lastCheck=0
 await assert.rejects(w.update([a],()=>true,send),/404/)
 await w.update([a],()=>true,send)
 assert.deepEqual(w.rows.map(r=>r.seq),[20,21,22,24])
 assert.equal(w.rows.at(-1).disc,true)
 w.clear()
})
test('cached HLS response does not wait for slow origin and stops on revocation',async t=>{
 const {relay,continuous}=await import('./relay.mjs')
 const https=(await import('node:https')).default
 const {Readable}=await import('node:stream')
 const pools=new Map([['testsingle',{allowed:[a],ready:[a]}]])
 let slow=false,finish
 t.mock.method(https,'get',(u,opts,cb)=>{
  const stream=Readable.from([u.pathname.endsWith('m3u8')?Buffer.from(content(50)):Buffer.alloc(564,71)])
  stream.statusCode=200;stream.headers={}
  if(slow)finish=()=>cb(stream)
  else cb(stream)
  return stream
 })
 const start=await relay('testsingle','live',a,pools)
 assert.match(start,/EXTINF/)
 await new Promise(resolve=>setTimeout(resolve,1400))
 slow=true
 try{
  const cached=await Promise.race([relay('testsingle','live',a,pools),new Promise(resolve=>setTimeout(()=>resolve('too slow'),250))])
  assert.equal(typeof finish,'function')
  assert.equal(cached,start)
  pools.get('testsingle').allowed=[]
  assert.equal(continuous('testsingle',pools),false)
  assert.equal(await relay('testsingle','live',null,pools),undefined)
 }finally{finish?.()}
})

test('a hung first backup does not block a second station feed',async()=>{
 const w=new Window('dgnews'),c=line('c')
 let failed=false,release
 const stuck=new Promise(resolve=>{release=resolve})
 const send=async u=>{
  if(failed&&u.hostname==='a.example')throw Error('offline')
  if(u.hostname==='b.example')await stuck
  if(u.pathname.endsWith('.m3u8'))return new Response(content(u.hostname==='a.example'?10:100))
  return new Response(Buffer.alloc(188*3,71))
 }
 try{
  await w.update([a],()=>true,send)
  failed=true;w.lastCheck=0
  await Promise.race([w.update([a,b,c],()=>true,send),new Promise((_,reject)=>setTimeout(()=>reject(Error('backup blocked')),3000).unref())])
  assert.equal(w.switchCount,1)
  assert.equal(w.rows.at(-1).seq,102)
  assert.match(w.rows.at(-1).origin,/c\.example/)
 }finally{release();w.clear()}
})

test('start on three ready segments, retain late reserve only while authorized',async()=>{
 for(const revoke of [true,false]){
  let grant=true,unblock
  const blocked=new Promise(resolve=>{unblock=resolve})
  const w=new Window('cctv1')
  const send=async u=>{
   if(u.pathname.endsWith('.m3u8'))return new Response(content(1)+'\n#EXTINF:5,\n4.ts')
   if(u.pathname==='/4.ts')await blocked
   return new Response(Buffer.alloc(564,71))
  }
  try{
   await Promise.race([w.update([a],()=>grant,send),new Promise((_,reject)=>setTimeout(()=>reject(Error('slow reserve')),550).unref())])
   assert.equal(w.rows.length,3)
   grant=!revoke
   unblock()
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(w.rows.length,revoke?3:4)
   if(!revoke)assert.equal(w.hold,5000)
  }finally{unblock();w.clear()}
 }
})
test('fresh probe skips a playlist roundtrip, stale or expired URLs refresh without leaking signed paths',async()=>{
 const {measure}=await import('./monitor.mjs')
 const {startup}=await import('./media.mjs')
 let requests=0,removed=false
 const send=async u=>{
  if(u.pathname.endsWith('.m3u8')){
   requests++
   return new Response(content(removed?10:1).replaceAll('.ts','.ts?token=hidden'))
  }
  if(removed&&Number.parseInt(u.pathname.slice(1))<10)throw Error('HTTP 410')
  return new Response(Buffer.alloc(564,71))
 }
 const result=await measure(a,send)
 assert.ok(result[startup])
 assert.doesNotMatch(JSON.stringify(result),/hidden/)
 for(const scenario of ['fresh','gone','expired']){
  const w=new Window('cctv1')
  const initial={...result[startup]}
  if(scenario==='expired')initial.expires=0
  removed=scenario==='gone'
  requests=0
  await w.update([{...a,[startup]:initial}],()=>true,send)
  assert.equal(requests,scenario==='fresh'?0:1)
  assert.doesNotMatch(w.manifest(),/hidden/)
  w.clear()
 }
})

test('DW ticker and speech share a timeline, wrap long captions and escape OCR text',()=>{
 const text=vtt({pts:12345,cues:[[1,6,'语音字幕']],ticker:'<标题>\n'+ '这是中文新闻'.repeat(12)},8)
 assert.match(text,/MPEGTS:12345/)
 assert.match(text,/line:73%\n新闻条/)
 assert.match(text,/line:54%\n语音字幕/)
 assert.doesNotMatch(text,/<标题>/)
 assert.ok(text.match(/line:73%/g).length>=2)
 assert.ok(text.split('\n').filter(x=>x.includes('这是')).every(x=>x.length<=28))
 assert.match(vtt({pts:0,cues:[],ticker:'底部新闻'},4),/新闻条 · 底部新闻/)
})
test('a temporarily missing standby segment keeps a contiguous reserve, but denial clears it',async()=>{
 const w=new Window('gdnews')
 let code=404,missing='/12.ts'
 const send=async u=>{
  if(u.pathname.endsWith('.m3u8'))return new Response(content(10))
  if(u.pathname===missing)throw Error('HTTP '+code)
  return new Response(Buffer.alloc(188*3,71))
 }
 assert.deepEqual((await w.warm(b,send)).map(x=>x.seq),[10,11])
 missing=''
 assert.deepEqual((await w.warm(b,send)).map(x=>x.seq),[10,11,12])
 w.spare=[]
 missing='/11.ts'
 assert.deepEqual((await w.warm(b,send)).map(x=>x.seq),[12])
 code=403
 await assert.rejects(w.warm(b,send),/403/)
 assert.equal(w.spare.length,0)
 w.clear()
})
