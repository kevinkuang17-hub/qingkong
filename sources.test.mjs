import test from 'node:test'
import assert from 'node:assert/strict'
import {ids,parse} from './sources.mjs'
const until='2030-01-01T00:00:00Z',url='https://media.example.org/a.m3u8'
test('all channels and expiry',()=>{
 assert.equal(ids.length,124)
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

test('TXT groups, exact station aliases, query strings and trusted alternatives',()=>{
 const txt=['广东,#genre#','TVS-4 [1080p],'+url+'?x=1,2#'+url+'?x=3','南方少兒（高清），'+url,
 '廣東經濟科教 线路 2,'+url,'广东综艺台,'+url,'翡翠台 backup,'+url,
 'TVB翡翠台（备用）,https://denied.example/x','CCTV5+,'+url].join('\n')
 const {out,skipped}=parse(txt,until,[new URL(url).origin],true)
 assert.deepEqual(Object.keys(out),['gdmovie','gdkids','gdedu','gdshow','jade'])
 assert.equal(out.gdmovie.url,url+'?x=1,2')
 assert.equal(out.gdmovie.alternates[0].url,url+'?x=3')
 assert.equal(skipped.length,2)
 assert.throws(()=>parse('广东影视,'+url,undefined))
})

test('match extended quality/carrier suffixes and common aliases',()=>{
 const txt=[
  'CCTV-1 [蓝光],'+url+'?a=1',
  '廣東體育 电信 50fps,'+url+'?a=2',
  '鳳凰衛視中文台 (原画),'+url+'?a=3',
  '珠江台 IPv4,'+url+'?a=4',
  'CCTV4K,'+url+'?a=5'
 ].join('\n')
 const {out,skipped}=parse(txt,until,[new URL(url).origin],true)
 assert.deepEqual(Object.keys(out),['cctv1','gdsports','phoenix','gdzj'])
 assert.deepEqual(skipped,['CCTV4K'])
})
