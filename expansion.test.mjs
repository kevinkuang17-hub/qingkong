import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import https from 'node:https'
import {scanStations,additions} from './expansion.mjs'
import {discover,matchProviders,stationCandidates} from './auto.mjs'
import {poll,status,published} from './monitor.mjs'
import {channels,ids,directory} from './directory.mjs'
import {viewer,changeAudience} from './accounts.mjs'
const sample=n=>fs.readFileSync('sample/720'+n+'.ts')
const media=[sample(0),sample(1),sample(2)]
const label=(title,url='https://edge.example/live.m3u8')=>'#EXTINF:-1,'+title+'\n'+url+'\n'
test('recognize local HLS stations while excluding unsafe labels, conflicts and existing channels',()=>{
 const title='广州法治'
 const candidate=scanStations(label(title))[0]
 assert.equal(candidate.station[3],3)
 assert.equal(scanStations(label('廣州法治 HD'))[0].id,candidate.id)
 for(const name of ['<img src=x>新闻','广东新闻','CCTV-1','浙江新闻 [Geo-blocked]','线路测试综合'])assert.equal(scanStations(label(name)).length,0)
 for(const url of ['https://127.0.0.1/index.m3u8','https://a.example/live.m3u8?token=xx','http://a.example/t.m3u8','https://a.example/udp/t.m3u8'])assert.equal(scanStations(label(title,url)).length,0)
 assert.equal(scanStations(label(title,'https://a.example:8443/live.m3u8?id=gzfz')).length,1)
 assert.equal(scanStations('#EXTINF:-1 tvg-name="深圳新闻",广州法治\nhttps://a.example/index.m3u8').length,0)
})
test('automatic probes require directory scope, then three progressing samples and viewer access',async t=>{
 const old=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'tv-expand-'))
 t.after(()=>{process.chdir(old);fs.rmSync(dir,{recursive:true})})
 process.chdir(dir);fs.mkdirSync('private')
 const rule={origins:[],directories:['regional'],until:'2099'}
 const save=x=>fs.writeFileSync('private/providers.json',JSON.stringify({...rule,...x}))
 const list='#EXTM3U\n'+label('广州法治')+label('广州新闻','https://other.example/story.m3u8')+label('佛山生活','https://other.example/story.m3u8')
 let now=Date.now(),n=0,calls=0
 t.mock.method(Date,'now',()=>now)
 await discover(async url=>{if(!url.includes('Guovin'))throw Error();return list})
 assert.equal(stationCandidates({...rule,directories:[]}).length,0)
 assert.equal(stationCandidates({...rule,expand:false}).length,0)
 const rows=stationCandidates(rule)
 assert.equal(rows.length,1)
 const id=rows[0].id
 assert.deepEqual(matchProviders(rows,{...rule,excluded:['https://edge.example']}),{})
 t.mock.method(https,'get',(u,opts,cb)=>{
  calls++
  const body=u.pathname.endsWith('.ts')?media[n]:Buffer.from('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+n+'\n#EXTINF:5,\n'+n+'.ts')
  const r=Readable.from([body]);r.statusCode=200;r.headers={};cb(r);return r
 })
 const step=async()=>{await poll();await new Promise(resolve=>setImmediate(resolve));now+=12500}
 save({expand:false});await step();assert.equal(calls,0)
 save({})
 for(n=0;n<3;n++){
  await step()
  assert.equal(ids.includes(id),false)
 }
 n=2;await step()
 assert.equal(additions.length,1)
 assert.ok(published(id))
 assert.equal(channels.find(x=>x[0]===id)[2],'广州法治')
 assert.equal(viewer({headers:{}}).allow(id),false)
 await changeAudience({action:'public',access:[3]})
 assert.ok(viewer({headers:{}}).allow(id))
 assert.ok(directory(status(),published,'https://tv.example').find(x=>x.id===id).available)
 assert.doesNotMatch(fs.readFileSync('private/discovered.json','utf8'),/https|edge/)
 save({expand:false});await step();assert.equal(published(id),false)
})

test('limit trials and rotate to fresh names before repeating failed stations',async()=>{
 const {stageStations}=await import('./expansion.mjs?rotation')
 const names=['江城综合','星湖综合','海州综合','梅林综合','临城综合','丰城综合']
 const rows=names.map((name,i)=>({...scanStations(label(name,'https://station'+i+'.example/index.m3u8'))[0],directories:['regional']}))
 const matched=Object.fromEntries(rows.map(r=>[r.id,r]))
 const step=now=>stageStations(rows,matched,()=>false,now,()=>true,new Set(['station5.example']))
 const first=step(1000)
 assert.equal(first.pending.length,4)
 assert.ok(first.pending.includes(rows[5].id))
 const next=step(32000)
 assert.equal(next.dropped.length,4)
 assert.equal(next.pending.length,2)
 assert.ok(next.pending.every(id=>!first.pending.includes(id)))
 assert.equal(step(64000).pending.length,0)
 assert.equal(step(1900000).pending.length,4)
})
