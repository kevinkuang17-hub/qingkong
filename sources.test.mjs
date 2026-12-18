import test from 'node:test'
import assert from 'node:assert/strict'
import {ids,parse} from './sources.mjs'
const until='2030-01-01T00:00:00Z',url='https://media.example.org/a.m3u8'
test('all channels and expiry',()=>{
 assert.equal(ids.length,50)
 const input=Object.fromEntries(ids.map(id=>[id,{url,until}]))
 assert.deepEqual(parse(JSON.stringify(input)).out,input)
})
test('match simplified/traditional labels and keep CCTV-5+ separate',()=>{
 const data=parse('#EXTM3U\n#EXTINF:-1,廣東體育\n'+url+'\n#EXTINF:-1,CCTV-5+\n'+url,until)
 assert.deepEqual(data.out,{gdsports:{url,until}})
 assert.deepEqual(data.skipped,['CCTV-5+'])
})
test('reject untrusted origins, duplicate channels and missing expiry',()=>{
 assert.throws(()=>parse(JSON.stringify({jade:url}),until,['https://other.example.org']))
 assert.throws(()=>parse(JSON.stringify({jade:url,翡翠台:url}),until))
 assert.throws(()=>parse(JSON.stringify({jade:url})))
})
