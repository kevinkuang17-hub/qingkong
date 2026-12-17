import {test} from 'node:test'
import assert from 'node:assert/strict'
import {discover,automatic,candidates,stats,matchProviders,globalCatalog} from './auto.mjs'
import {identify} from './sources.mjs'
import {readText} from './network.mjs'
const row=(channel,path,labels=[])=>({channel,url:'https://media.example/'+path+'.m3u8',quality:'720p',labels})
test('supplement regional lists, deduplicate and keep regional variants separate',async()=>{
 const rows=[row('CCTV4Asia.cn','four'),row('CCTV4K.cn','uhd'),row('CCTV4Europe.cn','eu'),row('CCTV4America.cn','us'),row('CCTV5Plus.cn','plus'),row('RTHKTV31.hk','31',['Geo-blocked']),row('TDMOuMun.mo','one'),row('TDMOuMun.mo','two'),row('Pearl.hk','offline',['Offline']),{...row('GuangdongSports.cn','gd'),referrer:'https://example.org'}]
 const global=JSON.stringify(rows)
 assert.throws(()=>globalCatalog('error'))
 assert.equal(identify('CCTV-4 亚洲版'),'cctv4')
 await discover(async url=>url.endsWith('.json')?global:'#EXTM3U\n#EXTINF:-1 tvg-id="TDMOuMun.mo",TDM Ou Mun\nhttps://media.example/one.m3u8')
 automatic()
 assert.equal(stats.directories,4)
 assert.deepEqual(stats.restricted,['rthk31'])
 assert.deepEqual(candidates().map(x=>x.id).sort(),['cctv4','macau','macau'])
 const policy={origins:['https://media.example'],until:'2099-01-01'}
 const matched=matchProviders(candidates(),policy)
 assert.equal(matched.cctv4.url,rows[0].url)
 assert.equal(matched.macau.alternates.length,1)
 assert.deepEqual(matchProviders(candidates(),{...policy,origins:[]}),{})
})
test('larger directory limit does not apply to HLS responses',async()=>{
 const text='x'.repeat(2097153)
 await assert.rejects(readText(new Response(text)),/too_big/)
 assert.equal((await readText(new Response(text),8388608)).length,text.length)
})
