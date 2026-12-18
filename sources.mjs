import fs from 'node:fs'
import {ids,channels} from './directory.mjs'
export {ids}
function norm(s){
 return s.normalize('NFKC').toLowerCase()
  .replace(/[廣東體育臺電視澳門資訊頻道綜藝聞財經兒錄無線濟鳳凰灣龍寧遼貴雲賽競衛區蘇蘭]/g,x=>'广东体育台电视澳门资讯频道综艺闻财经儿录无线济凤凰湾龙宁辽贵云赛竞卫区苏兰'['廣東體育臺電視澳門資訊頻道綜藝聞財經兒錄無線濟鳳凰灣龍寧遼貴雲賽競衛區蘇蘭'.indexOf(x)])
  .replace(/\.(cn|mo|hk)(@\w+)?$/,'')
  .replace(/\s*\[(geo-blocked|not 24\/7)\]/gi,'')
  .replace(/[\s_·-]/g,'')
  .replace(/(\(?(?:高清|超清|标清|fhd|hd|sd|1080[pi]|720p|576i|线路\d+)\)?)+$/,'')
  .replace(/^中央(?:电视台)?/,'央视').replace(/^cctv0(?=\d)/,'cctv')
}
const aliases=new Map([['凤凰香港','phoenixhk'],['东莞综合','dgnews'],['广州竞赛体育','gzsport'],['大湾区卫视','gdbay'],['tvb翡翠台','jade'],['tvb明珠台','pearl'],['凤凰中文','phoenix'],['凤凰资讯','phoenixnews'],['澳视卫星','tdmsat'],['gdtv新闻','gdnews'],['广东新闻台','gdnews'],['广东电视台新闻频道','gdnews'],['广东新闻频道','gdnews'],['gdxw','gdnews'],['珠江频道','gdzj'],['广州电视台综合频道','gztv'],['dwenglish','dwenglish'],['nhkworldjapan','nhkworld']])
for(const [alias,id] of Object.entries({cctv4asia:'cctv4','cctv4亚洲版':'cctv4','cctv4中文国际亚洲版':'cctv4',tdmoumun:'macau',tdminformation:'info',rthktv31:'rthk31',tvbjade:'jade',tvbpearl:'pearl',guangdongsports:'gdsports',gdtvsports:'gdsports',gdty:'gdsports',广体:'gdsports',广东电视台体育频道:'gdsports',无线翡翠台:'jade',无线明珠台:'pearl',香港翡翠台:'jade',香港明珠台:'pearl',澳视资讯:'info',港台31:'rthk31'}))aliases.set(alias,id)
for(const n of [31,32]){
 for(const label of ['港台','香港电台电视','rthktv'])aliases.set(label+n,'rthk'+n)
}
for(const [id,brand,title,group,extra=''] of channels){
 const variants=group?[title,title+'频道']:['央视'+id.slice(4),'央视'+title,id+title+'频道',id+'('+title+')']
 for(const a of [id,brand+title,...variants,...extra.split(' ').filter(Boolean)])aliases.set(norm(a),id)
}
export function identify(s){
 return typeof s==='string'?aliases.get(norm(s)):undefined
}
export function matchMeta(line){
 const tag=key=>line.match(new RegExp(key+'="([^"]+)"','i'))?.[1]
 const labels=[tag('tvg-id'),tag('tvg-name'),line.slice(line.lastIndexOf(',')+1)].filter(Boolean)
 if(labels.some(x=>/^(?:cctv|央视)(?:5(?:\+|plus|体育赛事|体育加)|[48]k)/.test(norm(x))))return
 const matched=new Set(labels.map(identify).filter(Boolean))
 return matched.size===1?[...matched][0]:undefined
}
export function parse(text,until,origins,multi=false){
 const out={}, skipped=[]
 function add(key,item){
  const id=identify(key)
  if(!id){skipped.push(key);return}
  if(out[id]&&!multi)throw Error('重复频道 '+id)
  try{
   const url=new URL(typeof item==='string'?item:item.url)
   const expiry=item.until||until
   if(!Number.isFinite(Date.parse(expiry))||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash||origins&&!origins.includes(url.origin))throw Error()
   const list=out[id]? [out[id],...out[id].alternates||[]]:[]
   if(list.some(x=>x.url===url.href)||list.length>=64){skipped.push(key);return}
   const record={url:url.href,until:expiry}
   if(!out[id])out[id]=record
   else (out[id].alternates??=[]).push(record)
  }catch{
   if(!multi)throw Error('请检查域名、地址和到期时间 '+id)
   skipped.push(key)
  }
 }
 const source=text.trim()
 if(source.startsWith('{')){
  for(const [key,item] of Object.entries(JSON.parse(source))){
   if(Array.isArray(item))for(const entry of item)add(key,entry)
   else{
    add(key,item)
    if(Array.isArray(item?.alternates))for(const entry of item.alternates)add(key,entry)
   }
  }
 }else{
  if(!source.startsWith('#EXTM3U'))throw Error('需要 M3U 或 JSON')
  let meta
  for(const row of source.split(/\r?\n/)){
   const line=row.trim()
   if(/^#EXTINF:/i.test(line))meta=line
   else if(line&&!line.startsWith('#')){
    if(!meta)throw Error('缺少频道名')
    const id=matchMeta(meta);if(id)add(id,line);else skipped.push(meta.slice(meta.lastIndexOf(",")+1));meta=null
   }
  }
  if(meta||!Object.keys(out).length)throw Error('无可用频道或清单不完整')
 }
 return {out,skipped}
}
export function local(){
 return parse(fs.existsSync('sources.json')?fs.readFileSync('sources.json','utf8'):'{}',undefined,undefined,true).out
}
