import {test} from 'node:test'
import assert from 'node:assert/strict'
import {catalog,approved,discover,automatic,stats} from './auto.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const until='2099-01-01'
const rows=['CCTV5.cn@HD','CCTV5Plus.cn@HD','TDMInformation.mo@SD','RTHKTV31.hk@SD']
const list='#EXTM3U\n'+rows.map((id,i)=>'#EXTINF:-1 tvg-id="'+id+'",Name '+(i===3?'[Geo-blocked]':'')+'\n'+(i===2?'http':'https')+'://tv.example/hd/ch.m3u8').join('\n')
test('public directory filters and exact channel approval',()=>{
 const entries=catalog(list)
 assert.deepEqual(entries.map(x=>x.id),['cctv5','info','rthk31'])
 assert.equal(entries.filter(x=>x.safe).length,1)
 assert.deepEqual(approved(entries,{}),{})
 assert.deepEqual(approved(entries,{cctv5:{until,prefixes:['https://tv.example/other/']}}),{})
 assert.ok(approved(entries,{cctv5:{until,prefixes:['https://tv.example/hd/']}}).cctv5)
})
test('auto load, replace, malformed file recovery and removal',async()=>{
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'qingkong-test-'))
 try{
  process.chdir(dir)
  await discover(async()=>list)
  assert.deepEqual(automatic(),{})
  assert.deepEqual(stats.pending,['cctv5','info'])
  fs.mkdirSync('imports')
  fs.writeFileSync('auto.json',JSON.stringify({until}))
  fs.writeFileSync('imports/a.m3u','#EXTM3U\n#EXTINF:-1,广东体育\nhttps://tv.example/gd.m3u8')
  assert.ok(automatic().gdsports)
  fs.writeFileSync('imports/a.m3u','#EXTM3U\n#EXTINF:-1,广东体育\nhttps://tv.example/updated.m3u8')
  assert.match(automatic().gdsports.url,/updated/)
  fs.writeFileSync('imports/a.m3u','bad')
  assert.ok(automatic().gdsports)
  assert.equal(stats.errors,1)
  fs.unlinkSync('imports/a.m3u')
  assert.deepEqual(automatic(),{})
 }finally{process.chdir(cwd);fs.rmSync(dir,{recursive:true})}
})

test('preserve distinct grants across files and remove only the deleted file',()=>{
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'qingkong-multi-'))
 try{
  process.chdir(dir)
  fs.mkdirSync('imports')
  for(const name of ['a','b','c']){
   const url='https://'+(name==='c'?'b':name)+'.example/live.m3u8'
   fs.writeFileSync('imports/'+name+'.json',JSON.stringify({cctv1:{url,until}}))
  }
  const line=automatic().cctv1
  assert.equal(line.alternates.length,1)
  assert.match(line.alternates[0].url,/a\.example/)
  fs.unlinkSync('imports/a.json')
  assert.equal(automatic().cctv1.alternates,undefined)
 }finally{process.chdir(cwd);fs.rmSync(dir,{recursive:true})}
})
