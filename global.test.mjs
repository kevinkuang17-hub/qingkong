import {test} from 'node:test'
import assert from 'node:assert/strict'
import {discover,automatic,candidates,stats,matchProviders,globalCatalog} from './auto.mjs'
import {identify} from './sources.mjs'
import {readText} from './network.mjs'
const row=(channel,path,labels=[])=>({channel,url:'https://media.example/'+path+'.m3u8',quality:'720p',labels})
test('supplement regional lists, deduplicate and keep regional variants separate',async()=>{
 const rows=[row('CCTV4Asia.cn','four'),row('CCTV4K.cn','uhd'),row('CCTV4Europe.cn','eu'),row('CCTV4America.cn','us'),row('CCTV5Plus.cn','plus'),row('RTHKTV31.hk','31',['Geo-blocked']),row('TDMOuMun.mo','one'),row('TDMOuMun.mo','two'),row('Pearl.hk','offline',['Offline']),{...row('GuangdongSports.cn','gd'),referrer:'https://example.org'}]
 const global=JSON.stringify(rows)
 assert.throws(()=>globalCatalog('error'))
 assert.equal(identify('CCTV-4 亚洲版'),'cctv4')
 await discover(async url=>url.endsWith('.json')?global:'#EXTM3U\n#EXTINF:-1 tvg-id="TDMOuMun.mo",TDM Ou Mun\nhttps://media.example/one.m3u8')
 automatic()
 assert.equal(stats.directories,8)
 assert.deepEqual(stats.restricted,['rthk31'])
 assert.deepEqual(candidates().map(x=>x.id).sort(),['cctv4','macau','macau'])
 const policy={origins:['https://media.example'],until:'2099-01-01'}
 const matched=matchProviders(candidates(),policy)
 assert.equal(matched.cctv4.url,rows[0].url)
 assert.equal(matched.macau.alternates.length,1)
 assert.deepEqual(matchProviders(candidates(),{...policy,origins:[]}),{})
})
test('larger directory limit does not apply to HLS responses',async()=>{
 const text='x'.repeat(2097153)
 await assert.rejects(readText(new Response(text)),/too_big/)
 assert.equal((await readText(new Response(text),8388608)).length,text.length)
})

test('supplement accepts exact aliases and public HLS candidates, not secrets or multicast proxies',async()=>{
 const {catalog}=await import('./auto.mjs')
 const urls=['https://tv.example/stream.m3u8','https://tv.example/tv.php?id=gdty','http://10.12.1.1/live.m3u8','https://tv.example/udp/239.2.3.4:1111','https://tv.example/main.m3u8?token=secret','https://tv.example/x.mp4']
 const text='#EXTM3U\n'+urls.map(url=>'#EXTINF:-1,广东体育\n'+url).join('\n')
 assert.deepEqual(catalog(text,true).map(x=>x.url.href),urls.slice(0,2))
 assert.equal(identify('TVB明珠台'),'pearl')
 assert.equal(identify('TVB翡翠台'),'jade')
})
test('provider selection reserves places for other approved hosts',()=>{
 const lines=Array.from({length:8},(_,i)=>({id:'cctv5',height:1080,url:'https://a.example/'+i+'.m3u8'}))
 lines.push({id:'cctv5',height:720,url:'https://b.example/one.m3u8'})
 const result=matchProviders(lines,{origins:['https://a.example','https://b.example'],until:'2099-01-01'})
 assert.equal(result.cctv5.alternates.length,5)
 assert.equal(result.cctv5.alternates[0].url,lines.at(-1).url)
})
test('broken endpoint backoff is bounded and clears after a successful probe',async()=>{
 const {probeDelay}=await import('./monitor.mjs')
 assert.equal(probeDelay(null),0)
 assert.equal(probeDelay({reason:'连接超时',failures:1}),15000)
 assert.equal(probeDelay({reason:'连接超时',failures:10}),120000)
 assert.equal(probeDelay({reason:'HTTP 403',failures:1}),300000)
 assert.equal(probeDelay({ok:true,failures:10}),30000)
})

test('monitor explores beyond six, preserves playback and keeps restricted routes cooling',async()=>{
 const {probeWindow}=await import('./monitor.mjs')
 const lines=Array.from({length:14},(_,i)=>({id:'dgnews',height:720,url:'https://media.example/'+i+'.m3u8'}))
 const head=matchProviders([...lines,...lines],{origins:['https://media.example'],until:'2099'},0,Infinity).dgnews
 const all=[head,...head.alternates].map(x=>({...x,key:'directory'}))
 assert.equal(all.length,14)
 const history=new Map(),now=1000000
 const local={key:'local',url:'https://other.example/local.m3u8'}
 const select=()=>probeWindow([local,...all],all[0],s=>history.get(s),now)
 for(let i=0;i<3;i++){
  const choices=select()
  assert.equal(choices.length,7)
  assert.ok(choices.includes(local)&&choices.includes(all[0]))
  for(const s of choices.slice(1))history.set(s,{ok:s===all[0]||s===all[9],checked:now,reason:'HTTP 403'})
 }
 assert.equal(history.size,14)
 history.set(all[13],{ok:false,checked:now-20000,reason:'连接超时'})
 assert.ok(select().includes(all[13])&&select().includes(all[9]))
})
