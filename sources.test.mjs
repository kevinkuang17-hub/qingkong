import test from 'node:test'
import assert from 'node:assert/strict'
import {ids,parse} from './sources.mjs'
const until='2030-01-01T00:00:00Z',url='https://media.example.org/a.m3u8'
test('all channels and expiry',()=>{
 assert.equal(ids.length,80)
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

test('new regional feeds match traditional labels and reject conflicting IDs',()=>{
 const labels=['廣州競賽','東莞新聞綜合','大灣區衛視','鳳凰香港台','黑龍江衛視','遼寧衛視','貴州衛視','雲南衛視']
 const rows=labels.map((name,i)=>'#EXTINF:-1,'+name+'\n'+url+'?n='+i)
 rows.push('#EXTINF:-1 tvg-id="JiangxiTV.cn",江西都市\n'+url)
 const parsed=parse('#EXTM3U\n'+rows.join('\n'),until)
 assert.deepEqual(Object.keys(parsed.out),['gzsport','dgnews','gdbay','phoenixhk','heilongjiang','liaoning','guizhou','yunnan'])
 assert.equal(parsed.skipped.length,1)
})
