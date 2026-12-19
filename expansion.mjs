import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {channels,ids,groupOf} from './directory.mjs'
import {norm,identify} from './sources.mjs'
import {external} from './network.mjs'

export const additions=[]
const path='private/discovered.json',limit=Math.max(8,Math.min(128,Number(process.env.TV_EXPAND_LIMIT)||64))
const byName=new Map()
const districts=/^(广东|广州|深圳|东莞|珠海|佛山|中山|汕头|江门|惠州|潮州|汕尾|湛江|阳江|茂名|揭阳|肇庆|清远|韶关|梅州|河源|云浮)/
function station(title){
 if(['新闻综合','生活资讯','公共频道','电视新闻'].includes(title))return
 if(!/^[\u4e00-\u9fff]{3,14}$/.test(title)||identify(title)||identify(title+'频道'))return
 if(!/^(?:[\u4e00-\u9fff]{2,7})(?:电视台|卫视|新闻综合|经济生活|新闻资讯|文化生活|社会经济|科技教育|公共新闻|都市生活|新闻|综合|民生|都市|公共|经济|科教|资讯|生活|文旅|文化|教育|少儿|体育|财经|法治|社会|影视|农村|农业|交通|旅游|纪录|娱乐|文体|综艺|戏剧|戏曲|国际|一套|二套|三套)$/.test(title))return
 const group=title.startsWith('香港')?1:title.startsWith('澳门')?2:districts.test(title)?3:title.endsWith('卫视')?4:6
 const id='auto'+createHash('sha256').update(title).digest('hex').slice(0,16)
 const city=title.match(/^([\u4e00-\u9fff]{2,4}?)(?:电视台|卫视|新闻|综合|民生|都市|公共|经济|科教|资讯|生活|文旅|文化|教育|少儿|体育|财经|法治|社会|影视|农村|农业|交通|旅游|纪录|娱乐|文体|综艺|戏剧|戏曲|科技|国际|一套|二套|三套)/)?.[1]
 const brand=city?(title.endsWith('卫视')?city:city+'电视'):'地方台'
 return [id,brand,title,group]
}
export function scanStations(text){
 const rows=[]
 let name
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim()
  if(line.startsWith('#EXTINF:')){
   name=null
   if(/geo.blocked|not 24\/7|offline|not available|轮播|测试|购物|付费|成人/i.test(line))continue
   const label=line.slice(line.lastIndexOf(',')+1)
   const key=norm(label).replace(/频道$/,'')
   const tags=[...line.matchAll(/tvg-(?:id|name)="([^"]+)"/gi)].map(x=>x[1])
   if(tags.some(t=>identify(t)||/[\u4e00-\u9fff]/.test(t)&&norm(t).replace(/频道$/,'')!==key))continue
   name=station(key)
   continue
  }
  if(!line)continue
  if(!name)continue
  const row=name;name=null
  try{
   const u=external(line)
   const safeQuery=!u.search||/^\?id=[a-z0-9_-]{1,40}$/i.test(u.search)
   if(u.protocol!=='https:'||!safeQuery||u.hash||!u.pathname.endsWith('.m3u8')||/\/(udp|rtp)\//i.test(u.pathname))continue
   rows.push({id:row[0],station:row,url:u.href})
  }catch{}
  if(rows.length>=500)break
 }
 return rows
}
function register(row){
 if(groupOf.has(row[0])||additions.length>=limit)return
 additions.push(row);channels.push(row);ids.push(row[0]);groupOf.set(row[0],row[3])
 byName.set(row[2],row[0])
}
export function restoreStations(){
 try{
  if(!fs.existsSync(path)||fs.statSync(path).size>8192)return
  const titles=JSON.parse(fs.readFileSync(path,'utf8'))
  if(Array.isArray(titles))for(const title of titles){
   const row=typeof title==='string'&&station(title)
   if(row)register(row)
  }
 }catch{console.warn('自动频道缓存读取失败')}
}
const trying=new Map(),cooldown=new Map(),lastTried=new Map()
export function stageStations(rows,matched,verified,now=Date.now(),failed=()=>false,workingHosts=new Set()){
 const candidates=new Map(rows.filter(x=>matched[x.id]).map(x=>[x.id,x.station]))
 const dropped=[]
 let dirty=false
 for(const [id,start] of trying){
  if(candidates.has(id)&&verified(id)){
   register(candidates.get(id));dirty=true;trying.delete(id)
  }else if(!candidates.has(id)||now-start>=120000||now-start>=30000&&failed(id)){
   trying.delete(id);dropped.push(id)
   if(candidates.has(id))cooldown.set(id,now+1800000)
  }
 }
 if(dirty){
  try{
   const temp=path+'.'+randomUUID()
   fs.writeFileSync(temp,JSON.stringify(additions.map(c=>c[2])),{flag:'wx',mode:0o600})
   fs.renameSync(temp,path)
  }catch{console.warn('自动频道缓存写入失败')}
 }
 for(const [id,until] of cooldown)if(until<=now||!candidates.has(id))cooldown.delete(id)
 for(const id of lastTried.keys())if(!candidates.has(id))lastTried.delete(id)
 const waiting=[...candidates.values()].filter(c=>!byName.has(c[2])&&!trying.has(c[0])&&!cooldown.has(c[0]))
 // Preference affects test order only. Each channel still has to qualify.
 const ranks=new Map()
 for(const row of rows){
  if(!matched[row.id])continue
  const priority=(workingHosts.has(new URL(row.url).hostname)?0:10)+(row.directories.length>1?0:5)
  ranks.set(row.id,Math.min(ranks.get(row.id)??Infinity,priority))
 }
 const rank=c=>ranks.get(c[0])+[3,1,2,4,6].indexOf(c[3])
 for(const c of waiting.sort((a,b)=>(lastTried.get(a[0])||0)-(lastTried.get(b[0])||0)||rank(a)-rank(b))){
  if(trying.size>=4||trying.size+additions.length>=limit)break
  trying.set(c[0],now);lastTried.set(c[0],now)
 }
 return {pending:[...trying.keys()],dropped,counts:{found:candidates.size,testing:trying.size,added:additions.length,limit}}
}
