import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {matchProviders,discover,candidates} from './auto.mjs'
import {providers,saveProviders} from './management.mjs'
const until='2099-01-01'
const row=(host,dir='cn',id='cctv1')=>({id,url:'https://'+host+'/live.m3u8',directories:[dir]})
test('saved directory scopes activate subsequent hosts without a browser or persistent host grants',()=>{
 const rule={origins:['https://manual.example'],directories:['cn'],until}
 assert.equal(matchProviders([row('new.example')],rule).cctv1.url,row('new.example').url)
 assert.deepEqual(matchProviders([row('new.example','mo')],rule),{})
 assert.deepEqual(matchProviders([row('new.example')],{...rule,excluded:['https://new.example']}),{})
 assert.deepEqual(matchProviders([row('new.example')],rule,Date.parse(until)),{})
 assert.deepEqual(matchProviders([row('10.1.1.1')],rule),{})
 assert.deepEqual(matchProviders([{...row('new.example'),url:'https://new.example/live.m3u8?token=abc'}],rule),{})
 const manual=row('manual.example','mo')
 assert.equal(matchProviders([row('new.example'),manual],rule).cctv1.url,manual.url)
 assert.deepEqual(rule.origins,['https://manual.example'])
})
test('automatic scopes persist across restart, deduplicate directories, honor opt-out and keep explicit exclusions',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qingkong-scope-')),cwd=process.cwd()
 try{
  process.chdir(dir);fs.mkdirSync('private')
  const change={origins:[],directories:['cn'],until}
  saveProviders(change)
  assert.deepEqual(providers().directories,['cn'])
  assert.throws(()=>saveProviders({...change,directories:['bogus']}))
  assert.throws(()=>saveProviders({...change,until:null}))
  await discover(async url=>url.endsWith('.json')?'[]':'#EXTM3U\n#EXTINF:-1,CCTV-1\nhttps://new.example/live.m3u8')
  const items=candidates()
  assert.equal(items.length,1)
  assert.ok(items[0].directories.includes('cn')&&items[0].directories.includes('mo'))
  assert.ok(matchProviders(items,providers()).cctv1)
  saveProviders({...change,excluded:['https://new.example']})
  assert.deepEqual(matchProviders(items,providers()),{})
  saveProviders({...change,directories:[]})
  assert.deepEqual(providers().origins,[])
  assert.deepEqual(matchProviders(items,providers()),{})
  saveProviders({...change,directories:[],excluded:[],origins:['https://new.example']})
  assert.ok(matchProviders(items,providers()).cctv1)
 }finally{process.chdir(cwd);fs.rmSync(dir,{recursive:true})}
})
