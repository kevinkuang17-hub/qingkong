import test from 'node:test'
import assert from 'node:assert/strict'
import {stableChoice,measure,trackProgress} from './monitor.mjs'
import {identify} from './sources.mjs'
import {extra} from './directory.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Readable} from 'node:stream'
const source={url:'https://example.org/channel.m3u8',until:'2099-01-01',priority:1}
test('backup holds until two successful primary checks, player errors cause failover',()=>{
 const primary={source,result:{ok:true,streak:1}},backup={source:{...source,priority:2,url:'https://alt.example.org/live.m3u8'},result:{ok:true}}
 assert.equal(stableChoice([primary,backup],backup.source),backup)
 primary.result.streak=2
 assert.equal(stableChoice([primary,backup],backup.source),primary)
 assert.equal(stableChoice([primary,backup],source,true),backup)
 assert.equal(stableChoice([primary,backup],backup.source),backup)
 backup.result.ok=false
 assert.equal(stableChoice([primary,backup],backup.source),primary)
})
test('live playlist frozen across checks, then recovers',async()=>{
 const probe=n=>measure(source,async url=>url.pathname.endsWith('ts')?new Response(Buffer.alloc(564,71)):new Response('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+n+'\n#EXTINF:6,\na.ts?key=test'))
 const first=trackProgress(await probe(100),null,1000)
 const stalled=trackProgress(await probe(100),first,90000)
 assert.equal(stalled.ok,false)
 assert.equal(trackProgress(await probe(101),stalled,100000).ok,true)
 assert.doesNotMatch(JSON.stringify(first),/key=test/)
})
test('extra stations match local and official identifiers',()=>{
 for(const [id,title,,tag] of extra){
  assert.equal(identify(title),id)
  assert.equal(identify(tag||id),id)
 }
})
test('viewer cannot stream restricted groups and sessions are revoked',async()=>{
 const cwd=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tv-users-'))
 try{
  process.chdir(tmp);fs.mkdirSync('private')
  const {viewer,login,changeAudience,audience}=await import('./accounts.mjs')
  const anon={headers:{}}
  assert.equal(viewer(anon).allow('cctv1'),true)
  await changeAudience({action:'public',access:[]})
  assert.equal(viewer(anon).allow('cctv1'),false)
  const record={action:'account',name:'member',access:[0],password:'local-test-account'}
  await changeAudience(record)
  const q=Readable.from([JSON.stringify(record)])
  Object.assign(q,{method:'POST',headers:{'x-real-ip':'test','content-type':'application/json'}})
  let cookie
  await login(q,{setHeader(k,v){cookie=v.split(';')[0]},writeHead(n){assert.equal(n,200)},end(){}})
  const user={headers:{cookie}}
  assert.equal(viewer(user).allow('cctv1'),true)
  assert.equal(viewer(user).allow('jade'),false)
  assert.doesNotMatch(JSON.stringify(audience()),/salt|hash|password/)
  await changeAudience({...record,password:'',disabled:true})
  assert.equal(viewer(user).allow('cctv1'),false)
 }finally{process.chdir(cwd);fs.rmSync(tmp,{recursive:true})}
})
