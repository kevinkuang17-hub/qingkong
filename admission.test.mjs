import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {measure,qualify,probeDelay,backupWait,published,config} from './monitor.mjs'

const line={url:'https://test.example/live.m3u8'}
async function sample(seq,clip=seq,bytes=fs.readFileSync('sample/720'+clip+'.ts')){
 const playlist='#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:'+seq+'\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nsegment.ts?signature='+seq
 return measure(line,async u=>new Response(u.pathname.endsWith('.ts')?bytes:playlist))
}
test('only three progressing media checks publish a station, a failed check resets admission',async()=>{
 const a=qualify(await sample(0),null,0)
 assert.ok(a.pending&&!a.ok)
 assert.equal(probeDelay(a,true),12000)
 const b=qualify(await sample(1),a,12000)
 assert.ok(b.pending&&!b.ok)
 const c=qualify(await sample(2),b,24000)
 assert.equal(c.ok,true)
 const failed=qualify({ok:false,reason:'连接超时'},c,25000)
 assert.equal(qualify(await sample(3),failed,40000).ok,false)
 assert.equal(qualify(await sample(1),c,41000).ok,false)
 assert.equal(qualify(await sample(3),c,120000).ok,false)
 assert.doesNotMatch(JSON.stringify(a),/signature/)
})
test('unchanged, alternating, too-frequent and audio-only samples cannot qualify',async()=>{
 for(const [seq,clips,step] of [[[0,0,0],[0,1,2],12000],[[0,1,2],[1,1,1],12000],[[0,1,2],[0,1,0],12000],[[0,1,2],[0,1,2],500]]){
  let previous
  for(let n=0;n<3;n++)previous=qualify(await sample(seq[n],clips[n]),previous,n*step)
  assert.equal(previous.ok,false)
 }
 assert.equal(qualify({ok:true,format:'Audio'}).ok,false)
 let row
 for(let i=0;i<3;i++){
  const bytes=Buffer.alloc(8192,71);bytes[14]=i
  row=qualify(await sample(i,i,bytes),row,i*12000)
 }
 assert.equal(row.reason,'未检测到视频时间戳')
})
test('stale and revoked sources are not advertised',()=>{
 config.test={until:'2099-01-01',confirmedAt:1000}
 try{
  assert.ok(published('test',2000))
  assert.ok(!published('test',91000))
  config.test.until='1970-01-01'
  assert.ok(!published('test',2000))
 }finally{delete config.test}
})

test('backup queue shares one deadline without skipping the main stream or forced repairs',()=>{
 assert.equal(backupWait(false,false,true,9000,2000),7000)
 assert.equal(backupWait(false,false,true,9000,9000),-1)
 assert.equal(backupWait(true,false,true,9000,12000),0)
 assert.equal(backupWait(false,true,true,9000,12000),0)
 assert.equal(backupWait(false,false,false,9000,12000),0)
})
