import test from 'node:test'
import assert from 'node:assert/strict'
import {directory,m3u,ids} from './directory.mjs'
import {feedPath} from './feeds.mjs'
test('stable channel identities, unavailable channels excluded from M3U',()=>{
 const snapshot={channels:ids.map(id=>({id,state:id==='jade'?'offline':'online',url:'https://upstream.example/secret'}))}
 const rows=directory(snapshot,id=>id!=='info','https://tv.example')
 const playlist=m3u(rows)
 assert.equal(new Set(rows.map(r=>r.id)).size,124)
 assert.equal(playlist.match(/#EXTINF/g).length,ids.length-2)
 assert.ok(playlist.includes('https://tv.example/live/gdsports.m3u8'))
 assert.doesNotMatch(JSON.stringify(rows),/secret|jade.m3u8|info.m3u8/)
 assert.equal(m3u(directory(snapshot,()=>false,'')),'#EXTM3U\n')
})
test('ingest path disallows unexpected files and traversal',()=>{
 for(const path of ['/feeds/cctv1/../sources.json','/feeds/gdsports/config.json','/feeds/demo/index.m3u8','/feeds/cctv1/sub/a.ts']){
  assert.equal(feedPath(path),undefined)
 }
})
