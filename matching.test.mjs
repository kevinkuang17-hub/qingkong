import {test} from 'node:test'
import assert from 'node:assert/strict'
import {identify,matchMeta,parse} from './sources.mjs'
import {matchProviders} from './auto.mjs'
const until='2099-01-01'
test('aliases, full width and traditional labels',()=>{
 for(const s of ['广东体育频道','廣東體育 HD','GD Sports','GDTV Sports','GD TY','广东体育(1080p)'])assert.equal(identify(s),'gdsports',s)
 for(const s of ['中央五套','ＣＣＴＶ－５ 高清','CCTV05 体育','央视体育'])assert.equal(identify(s),'cctv5',s)
 assert.equal(identify('無線翡翠台'),'jade')
 assert.equal(identify('澳門資訊'),'info')
 assert.equal(matchMeta('#EXTINF:-1 tvg-id="unknown" tvg-name="廣東體育",channel 47'),'gdsports')
})
test('reject ambiguous and special channels',()=>{
 for(const s of ['CCTV-5+','CCTV5 Plus','CCTV5体育赛事','CCTV4K','CCTV-8K','CCTV-1错台'])assert.equal(identify(s),undefined,s)
 assert.equal(matchMeta('#EXTINF:-1 tvg-id="CCTV5.cn@HD",CCTV-5+'),undefined)
 assert.equal(matchMeta('#EXTINF:-1 tvg-id="CCTV1.cn",CCTV-2'),undefined)
})
test('one playlist yields multiple distinct allowed routes with bad entries isolated',()=>{
 const text='#EXTM3U\n'+['a','a','b','other'].map(x=>'#EXTINF:-1,CCTV5\nhttps://'+(x==='other'?'other':'media')+'.example/'+x).join('\n')
 const {out,skipped}=parse(text,until,['https://media.example'],true)
 assert.equal(skipped.length,2)
 assert.equal(out.cctv5.alternates.length,1)
 assert.equal(out.cctv5.alternates[0].url,'https://media.example/b')
})
test('trusted origin follows new addresses, not different hosts or expired rights',()=>{
 const rule={origins:['https://media.example'],until}
 const source=(path,id='jade')=>({id,url:'https://media.example/'+path,height:720})
 const lines=[source('1'),source('2'),source('1'),source('3','info'),{id:'pearl',url:'https://media.example.invalid/test'}]
 const out=matchProviders(lines,rule)
 assert.deepEqual(Object.keys(out),['jade','info'])
 assert.equal(out.jade.alternates.length,1)
 assert.equal(matchProviders([source('4')],rule).jade.url,'https://media.example/4')
 assert.deepEqual(matchProviders(lines,rule,Date.parse(until)),{})
})
