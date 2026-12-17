import fs from 'node:fs'
export const groups=['CCTV 央视','香港','澳门','广东']
const cctv='综合 财经 综艺 中文国际 体育 电影 国防军事 电视剧 纪录 科教 戏曲 社会与法 新闻 少儿 音乐 奥林匹克 农业农村'.split(' ')
const numbers='一 二 三 四 五 六 七 八 九 十 十一 十二 十三 十四 十五 十六 十七'.split(' ')
export const channels=cctv.map((n,i)=>['cctv'+(i+1),'CCTV-'+(i+1),n,0,'央视'+numbers[i]+'套 央视'+(i+1)+'套'])
channels.push(['jade','TVB','翡翠台',1],['pearl','TVB','明珠台',1],['rthk31','RTHK 31','港台电视31',1,'香港電台電視31'],['macau','TDM','澳视澳门',2],['info','TDM','澳门资讯',2],['gdsports','GDTV','广东体育',3,'广东体育频道 广东体育台 廣東體育頻道 廣東體育台 GDTV体育 GD Sports'])
export const ids=channels.map(c=>c[0])
export function baseURL(){
 const env=fs.existsSync('.env')?fs.readFileSync('.env','utf8'):''
 const domain=process.env.TV_DOMAIN||env.match(/^TV_DOMAIN=([\w.-]+)\s*$/m)?.[1]
 const base=process.env.TV_PUBLIC_URL||env.match(/^TV_PUBLIC_URL=(\S+)$/m)?.[1]||(domain?'https://'+domain:'')
 if(!base)return ''
 const u=new URL(base)
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Invalid TV_PUBLIC_URL')
 return u.origin
}
export function directory(snapshot,active,base){
 const states=new Map(snapshot.channels.map(row=>[row.id,row]))
 return channels.map(([id,brand,title,group])=>{
  const state=states.get(id)
  const available=active(id)&&['online','fallback','unstable'].includes(state?.state)
  return {id,name:brand+' '+title,group:groups[group],state:state?.state||'empty',checked:state?.checked||null,available,url:available?base+'/live/'+id+'.m3u8':null}
 })
}
export function m3u(rows){
 const lines=['#EXTM3U']
 for(const c of rows)if(c.available){
  lines.push('#EXTINF:-1 tvg-id="'+c.id+'" tvg-name="'+c.name+'" group-title="'+c.group+'",'+c.name,c.url)
 }
 return lines.join('\n')+'\n'
}
