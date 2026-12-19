import fs from 'node:fs'
import {ids,channels} from './directory.mjs'
export {ids}
const trad='頭國際贛廈峽樂娛廣東體臺電視門資訊頻綜藝聞財經兒錄無線濟鳳灣龍寧遼貴雲賽競衛區蘇蘭漢陝魯閩滬瓊劇戲農軍奧醫聯華僑亞歐環紀實動氣導聽鄉鎮縣號碼備網絡業產學術寶慶陽陰豐義興達遠連運進選邊開關閣陸險隨雙雜離霧靜響頁順領題類風飛館馬鮮鳥鳴鴻鶴麥黃齊龜'
const simp='头国际赣厦峡乐娱广东体台电视门资讯频综艺闻财经儿录无线济凤湾龙宁辽贵云赛竞卫区苏兰汉陕鲁闽沪琼剧戏农军奥医联华侨亚欧环纪实动气导听乡镇县号码备网络业产学术宝庆阳阴丰义兴达远连运进选边开关阁陆险随双杂离雾静响页顺领题类风飞馆马鲜鸟鸣鸿鹤麦黄齐龟'
export function norm(s){
 return s.normalize('NFKC').toLowerCase()
  .replace(new RegExp('['+trad+']','g'),x=>simp[trad.indexOf(x)])
  .replace(/\s*\[(geo-blocked|not 24\/7)\]/gi,'')
  .replace(/\.(cn|mo|hk)(@\w+)?$/,'')
  .replace(/[\s_·-]/g,'')
  .replace(/(?:[【(\[]?(?:高清|超清|标清|普清|蓝光|原画|流畅|极速|fhd|uhd|hd|sd|2k|1080[pi]|720p|576i|540p|480p|360p|1920x1080|1280x720|50fps|60fps|25fps|hevc|h265|h264|avc|ipv4|ipv6|电信|联通|移动|广电|主线|备线|路线\d+|线路\d+|源\d+|#\d+|backup|备用|備用)[】)\]]?)+$/,'')
  .replace(/\.(cn|mo|hk)(@\w+)?$/,'')
  .replace(/^中央(?:电视台)?/,'央视').replace(/^cctv0(?=\d)/,'cctv')
}
const aliases=new Map([['凤凰香港','phoenixhk'],['凤凰卫视香港台','phoenixhk'],['东莞综合','dgnews'],['广州竞赛体育','gzsport'],['大湾区卫视','gdbay'],['tvb翡翠台','jade'],['tvb明珠台','pearl'],['翡翠台','jade'],['明珠台','pearl'],['凤凰中文','phoenix'],['凤凰卫视中文台','phoenix'],['凤凰资讯','phoenixnews'],['凤凰卫视资讯台','phoenixnews'],['澳视卫星','tdmsat'],['澳视澳门','macau'],['澳视澳门台','macau'],['澳门澳视','macau'],['tdm澳视澳门','macau'],['澳门资讯','info'],['澳门资讯台','info'],['tdm澳门资讯','info'],['澳广视资讯','info'],['gdtv新闻','gdnews'],['广东新闻','gdnews'],['广东新闻台','gdnews'],['广东电视台新闻频道','gdnews'],['广东电视台新闻','gdnews'],['广东广播电视台新闻频道','gdnews'],['广东新闻频道','gdnews'],['gdxw','gdnews'],['珠江频道','gdzj'],['珠江台','gdzj'],['广东珠江台','gdzj'],['广东珠江频道','gdzj'],['广州电视台综合频道','gztv'],['香港viutv','viutv'],['香港hoytv','hoytv'],['dwenglish','dwenglish'],['nhkworldjapan','nhkworld'],['cgtnenglish','cgtn'],['cgtn英语','cgtn'],['euronews','euronews'],['trtworld','trtworld'],['bbcnews','bbcnews'],['cctv16奥林匹克','cctv16'],['央视奥林匹克','cctv16'],['奥林匹克频道','cctv16'],['青田综合','qingtian'],['青田新闻综合','qingtian'],['缙云综合','jinyun'],['缙云电视台','jinyun'],['萧山生活频道','xslife'],['邯郸科教','hdkj'],['昌黎新闻综合','changli'],['平泉新闻综合','pingquan'],['邢台生活频道','xtlife'],['苏州文化生活频道','szculture'],['苏州生活资讯频道','szlife'],['苏州社会经济频道','szecon']])
for(const [alias,id] of Object.entries({cctv4asia:'cctv4','cctv4亚洲版':'cctv4','cctv4中文国际亚洲版':'cctv4',tdmoumun:'macau',tdminformation:'info',rthktv31:'rthk31',tvbjade:'jade',tvbpearl:'pearl',guangdongsports:'gdsports',gdtvsports:'gdsports',gdty:'gdsports',广体:'gdsports',广东电视台体育频道:'gdsports',无线翡翠台:'jade',无线明珠台:'pearl',香港翡翠台:'jade',香港明珠台:'pearl',澳视资讯:'info',港台31:'rthk31'}))aliases.set(alias,id)
for(const [id,number,title] of [['gdedu',1,'经济科教'],['gdmovie',4,'影视'],['gdkids',5,'少儿']]){
 for(const alias of ['tvs'+number,'tvs'+number+title,'南方'+title,'广东'+title+'台','广东电视台'+title+'频道']){
  aliases.set(alias,id)
 }
}
for(const [id,labels] of Object.entries({
 czpublic:['潮州电视台公共频道'],jmnews:['江门新闻综合','江门电视台综合频道'],fsnews:['佛山新闻综合','佛山电视台综合频道'],
 stnews:['汕头新闻综合','汕头电视台综合频道'],stecon:['汕头经济生活'],gzmetro:['广州南国都市'],
 southeast:['福建东南卫视'],straits:['福建海峡卫视'],gxworld:['广西国际频道'],gxnews:['广西新闻频道'],
 fzlife:['福州生活频道'],fzkids:['福州少儿频道'],hnent:['湖南娱乐频道'],gannews:['赣州新闻'],ycnews:['三峡综合']
}))for(const label of labels)aliases.set(norm(label),id)
aliases.set('广东综艺台','gdshow')
aliases.set('广东电视台综艺频道','gdshow')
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
 }else if(!source.startsWith('#EXTM3U')){
  // IPTV TXT: channel,url#url. Keep query parameters byte-for-byte.
  for(const row of source.split(/\r?\n/)){
   const line=row.trim()
   if(!line||line.startsWith('#'))continue
   const comma=line.search(/[,，]/)
   if(comma<=0)throw Error('需要 M3U、TXT 或 JSON')
   const name=line.slice(0,comma).trim(),urls=line.slice(comma+1).trim()
   if(/^#genre#$/i.test(urls))continue
   for(const url of urls.split(/#(?=https?:\/\/)/i))add(name,url.trim())
  }
  if(!Object.keys(out).length)throw Error('无可用频道')
 }else{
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
