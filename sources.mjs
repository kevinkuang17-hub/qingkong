import fs from 'node:fs'
const names={jade:'翡翠台',pearl:'明珠台',rthk31:'港台电视31 香港电台电视31',macau:'澳视澳门',info:'澳门资讯',gdsports:'广东体育 广东体育频道 广东体育台 GDTV体育'}
for(let i=1;i<=17;i++)names['cctv'+i]='央视'+i+'套'
export const ids=Object.keys(names)
function norm(s){
 return s.toLowerCase().replace(/[廣東體育臺電視澳門資訊頻道]/g,x=>'广东体育台电视澳门资讯频道'['廣東體育臺電視澳門資訊頻道'.indexOf(x)]).replace(/[\s_-]/g,'').replace(/(高清|超清|hd|1080p|720p)$/,'')
}
const aliases=new Map()
for(const [alias,id] of Object.entries({tdmoumun:"macau",tdminformation:"info",rthktv31:"rthk31",tvbjade:"jade",tvbpearl:"pearl",guangdongsports:"gdsports",gdtvsports:"gdsports"}))aliases.set(alias,id)
for(const id of ids)for(const a of [id,...names[id].split(' ')])aliases.set(norm(a),id)
export function identify(s){
 const key=norm(s.replace(/\.(cn|mo|hk)(@.*)?$/i,"").replace(/\s*[(\[].*$/,""))
 return aliases.get(key)||(/^cctv(1[0-7]|[1-9])(?=[\u4e00-\u9fff])/.exec(key)?.[0])
}
export function parse(text,until,origins){
 const out={}, skipped=[]
 function add(key,item){
  const id=identify(key)
  if(!id){skipped.push(key);return}
  if(out[id])throw Error('重复频道 '+id)
  const url=new URL(typeof item==='string'?item:item.url)
  const expiry=item.until||until
  if(!Number.isFinite(Date.parse(expiry))||url.protocol!=='https:'||url.username||url.password||url.hash||origins&&!origins.includes(url.origin))throw Error('请检查域名、地址和到期时间 '+id)
  out[id]={url:url.href,until:expiry}
 }
 const source=text.trim()
 if(source.startsWith('{')){
  for(const [id,item] of Object.entries(JSON.parse(source)))add(id,item)
 }else{
  if(!source.startsWith('#EXTM3U'))throw Error('需要 M3U 或 JSON')
  let key
  for(const row of source.split(/\r?\n/)){
   const line=row.trim()
   if(line.startsWith('#EXTINF:')){
    const tag=line.match(/tvg-id="([^"]+)"/i)?.[1]
    key=tag&&identify(tag)?tag:line.slice(line.lastIndexOf(',')+1)
   }else if(line&&!line.startsWith('#')){
    if(!key)throw Error('缺少频道名')
    add(key,line);key=null
   }
  }
  if(key||!Object.keys(out).length)throw Error('无可用频道或清单不完整')
 }
 return {out,skipped}
}
export function local(){
 return parse(fs.existsSync('sources.json')?fs.readFileSync('sources.json','utf8'):'{}').out
}
