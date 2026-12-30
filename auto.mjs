import {scanStations} from './expansion.mjs'
import {extra} from './directory.mjs'
import {autoEligible,external,contradicts} from './network.mjs'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {matchMeta,parse} from './sources.mjs'

const supplements={
 free:'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8',
 regional:'https://raw.githubusercontent.com/Guovin/iptv-api/gd/output/result.m3u',
 localtv:'https://raw.githubusercontent.com/suxuang/myIPTV/main/ipv4.m3u',
 regionalExtra:'https://raw.githubusercontent.com/suxuang/myIPTV/main/ipv6.m3u'
}
const backfills=[
 'https://raw.githubusercontent.com/Guovin/iptv-api/master/output/result.m3u',
 'https://raw.githubusercontent.com/Kimentanm/aptv/master/m3u/iptv.m3u'
]
export const directoryNames={cn:'IPTV-org · 内地',hk:'IPTV-org · 香港',mo:'IPTV-org · 澳门',global:'IPTV-org · 全球',free:'Free-TV',regional:'Guovin',localtv:'suxuang',regionalExtra:'suxuang 补充目录（仅兼容线路）'}
const regions=Object.keys(directoryNames)
const known=new Map([
 ...extra.filter(row=>row[3]).map(([id,,,tag])=>[tag,id]),
 ...Array.from({length:17},(_,i)=>['CCTV'+(i+1)+'.cn','cctv'+(i+1)]),
 ['CCTV4Asia.cn','cctv4'],['GuangdongSports.cn','gdsports'],['Jade.hk','jade'],['Pearl.hk','pearl'],
 ['TDMOuMun.mo','macau'],['TDMInformation.mo','info'],['RTHKTV31.hk','rthk31']
])
export function globalCatalog(body){
 const rows=JSON.parse(body)
 if(!Array.isArray(rows)||!rows.length)throw Error('catalog')
 const result=[]
 for(const row of rows){
  const id=known.get(row?.channel)
  if(id==='dwenglish'&&row.feed!=='English')continue
  if(!id||row.user_agent||row.referrer||typeof row.url!=='string'||!Array.isArray(row.labels))continue
  if(row.labels.some(label=>!['Geo-blocked','Not 24/7'].includes(label)))continue
  let url
  try{url=new URL(row.url)}catch{continue}
  if(url.search)continue
  result.push(item(id,url,row.labels.join(' '),Number(row.quality?.match?.(/^(\d+)p$/)?.[1]||0)))
 }
 return result
}
function item(id,url,info,height,endpoint=false){
 const geo=/geo-blocked/i.test(info)
 const allowed=!geo&&!url.username&&!url.password&&!url.hash&&!/not available|offline/i.test(info)&&(endpoint||url.pathname.endsWith('.m3u8'))
 return {id,url,geo,safe:allowed&&url.protocol==='https:',http:allowed&&url.protocol==='http:',height}
}
const cache=new Map()
const catalogCachePath='private/catalog-cache.json'
let nextRun=0,fetching=false
export function loadCatalogCache(now=Date.now()){
 try{
  if(!fs.existsSync(catalogCachePath)||fs.statSync(catalogCachePath).size>16*1024*1024)return
  const saved=JSON.parse(fs.readFileSync(catalogCachePath,'utf8'))
  if(!Number.isSafeInteger(saved?.at)||now-saved.at>=1800000)return
  for(const [region,entry] of Object.entries(saved.regions||{})){
   if(!Object.hasOwn(directoryNames,region)||!Array.isArray(entry.items))continue
   const items=[]
   for(const x of entry.items){
    try{items.push({...x,url:new URL(x.url),region})}catch{}
   }
   cache.set(region,{stations:Array.isArray(entry.stations)?entry.stations:[],multicast:new Set(entry.multicast||[]),at:entry.at||saved.at,items})
  }
  if(cache.size){
   stats.directories=cache.size
   stats.checked=saved.at
  }
 }catch{}
}
function saveCatalogCache(){
 try{
  if(!fs.existsSync('private')||!cache.size)return
  const regionsData={}
  for(const [region,entry] of cache){
   regionsData[region]={
    at:entry.at,
    multicast:[...entry.multicast],
    stations:entry.stations,
    items:entry.items.map(x=>({...x,url:x.url.href}))
   }
  }
  const tmp=catalogCachePath+'.'+randomUUID()
  fs.writeFileSync(tmp,JSON.stringify({at:Date.now(),regions:regionsData}),{mode:0o600,flag:'wx'})
  fs.renameSync(tmp,catalogCachePath)
 }catch{}
}
export const stats={total:regions.length,restricted:[],multicastOnly:[],directories:0,matched:0,eligible:0,files:0,errors:0,checked:0,pending:[],approved:0}
export function catalog(text,supplement=false,multicast=new Set()){
 if(!text.trim().startsWith('#EXTM3U'))throw Error()
 const result=[]
 let meta=''
 for(const line of text.split(/\r?\n/).map(s=>s.trim())){
  if(line.startsWith('#EXTINF:'))meta=line
  if(!meta||!line||line.startsWith('#'))continue
  const info=meta
  meta=''
  const id=matchMeta(info)
  if(!id)continue
  let url
  try{url=new URL(line)}catch{continue}
  if(['udp:','rtp:'].includes(url.protocol)||/^\/(udp|rtp)\//i.test(url.pathname)){
   multicast.add(id)
   continue
  }
  if(supplement){
   try{external(url)}catch{continue}
   if(contradicts(id,url)||url.hash||url.username||url.password)continue
   // Exclude tokens, nested URLs, multicast proxies and unknown scripts.
   if(url.search&&!/^\?id=[a-z0-9_-]{1,40}$/i.test(url.search))continue
   if(/\/(?:udp|rtp)\/|@|\.mp4$|\.flv$/i.test(url.pathname))continue
   // Some regional catalogs publish extension-based aliases. Never fetch arbitrary scripts.
   const alias=!url.search&&/^\/[a-z0-9-]{3,64}\.ctv$/i.test(url.pathname)
   if(!alias&&!/\.m3u8$/i.test(url.pathname)&&!/^\/(?:[a-z0-9_-]+\/)?[a-z0-9_-]{3,40}$/i.test(url.pathname)&&!(/\.php$/i.test(url.pathname)&&url.search))continue
   const row=item(id,url,info,Number(info.match(/(\d{3,4})p/i)?.[1]||0),true)
   result.push(row)
   continue
  }
  result.push(item(id,url,info,Number(info.match(/\((\d+)p\)/)?.[1]||0)))
 }
 return result
}
export function expedite(){
 if(process.env.TV_ECO_MODE==='1')return
 if(stats.checked)nextRun=Math.min(nextRun,Math.max(stats.checked+120000,Date.now()))
}
function mirrorUrls(url){
 const list=[url]
 const prefix=(process.env.TV_GITHUB_MIRROR||'').trim()
 const raw=url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/)
 if(raw){
  if(prefix)list.push(prefix.replace(/\/+$/,'')+'/'+url)
  list.push(`https://cdn.jsdelivr.net/gh/${raw[1]}/${raw[2]}@${raw[3]}/${raw[4]}`)
 }
 return list
}
export async function discover(get){
 if(fetching||Date.now()<nextRun)return
 fetching=true
 try{
  const results=await Promise.allSettled(regions.map(async region=>{
   const global=region==='global'
   const url=supplements[region]||(global?'https://iptv-org.github.io/api/streams.json':'https://iptv-org.github.io/iptv/countries/'+region+'.m3u')
   const limit=global?8388608:2097152
   let body,lastErr
   for(const target of mirrorUrls(url)){
    try{body=await get(target,AbortSignal.timeout(15000),limit);break}
    catch(e){lastErr=e}
   }
   if(body===undefined)throw lastErr||Error('catalog')
   const multicast=new Set()
   const items=global?globalCatalog(body):catalog(body,!!supplements[region],multicast)
   if(region==='regional'){
    const seenUrls=new Set(items.map(x=>x.url.href))
    const perId=new Map()
    for(const x of items)perId.set(x.id,(perId.get(x.id)||0)+1)
    const extraLists=await Promise.allSettled(backfills.map(async src=>{
     for(const target of mirrorUrls(src)){
      try{return await get(target,AbortSignal.timeout(12000),2097152)}catch{}
     }
     return ''
    }))
    for(const r of extraLists){
     if(r.status!=='fulfilled'||!r.value)continue
     try{
      for(const row of catalog(r.value,true,multicast)){
       if(seenUrls.has(row.url.href)||(perId.get(row.id)||0)>=8)continue
       seenUrls.add(row.url.href)
       perId.set(row.id,(perId.get(row.id)||0)+1)
       items.push(row)
      }
     }catch{}
    }
   }
   const stations=['regional','localtv','regionalExtra','cn','hk','mo','free'].includes(region)?scanStations(body):[]
   if(region==='free'){
    try{
     const sportsBody=await get('https://iptv-org.github.io/iptv/categories/sports.m3u',AbortSignal.timeout(15000),2097152)
     stations.push(...scanStations(sportsBody,true))
    }catch{}
   }
   if(!items.length&&!stations.length)throw Error('empty directory')
   cache.set(region,{stations,multicast,at:Date.now(),items:items.map(x=>({...x,region}))})
  }))
  stats.directories=results.filter(r=>r.status==='fulfilled').length
  stats.checked=Date.now()
  if(stats.directories)saveCatalogCache()
  nextRun=stats.checked+(stats.directories===regions.length?(process.env.TV_ECO_MODE==='1'?3600000:900000):60000)
  console.log('catalog refresh',stats.directories,'/',regions.length)
 }finally{fetching=false}
}

// Never mutate cached file records or transfer one URL's grant to another.
function merge(out,id,line){
 const {alternates=[],...first}=line
 const existing=out[id]
 const all=[first,...alternates,...(existing?[existing,...existing.alternates||[]]:[])]
 const unique=new Map()
 for(const {url,until} of all){
  if(Date.parse(until)>Date.now()&&!unique.has(url))unique.set(url,{url,until})
 }
 const [head,...rest]=[...unique.values()].slice(0,64)
 if(head)out[id]=rest.length?{...head,alternates:rest}:head
}
export function approved(items,rules,now=Date.now()){
 const out={}
 for(const {id,url,safe} of items.filter(x=>x.safe).sort((a,b)=>b.height-a.height)){
  const rule=rules[id]
  if(!safe||!rule||!(Date.parse(rule.until)>now)||!Array.isArray(rule.prefixes))continue
  if(rule.prefixes.some(prefix=>typeof prefix==='string'&&prefix.endsWith('/')&&url.href.startsWith(prefix))){
   const head=out[id]
   const line={url:url.href,until:rule.until}
   if(!head)out[id]=line
   else if(head.url!==line.url&&(head.alternates?.length||0)<63&&!head.alternates?.some(x=>x.url===line.url)){
    (head.alternates??=[]).push(line)
   }
  }
 }
 return out
}

const inbox=new Map()
function merged(){
 const rows=regions.map(k=>cache.get(k)).filter(c=>c&&Date.now()-c.at<3600000).flatMap(c=>c.items)
 const denied=new Set(rows.filter(x=>x.geo).map(x=>x.id+' '+x.url.href))
 const channels=new Map()
 for(const row of rows){
  if(row.geo)continue
  if(!channels.has(row.url.href))channels.set(row.url.href,row.id)
  else if(channels.get(row.url.href)!==row.id)channels.set(row.url.href,null)
 }
 return rows.filter(x=>x.geo||!denied.has(x.id+' '+x.url.href)&&channels.get(x.url.href)===x.id)
}
export function automatic(){
 const all=merged()
 const usable=new Set(all.filter(x=>x.safe||x.http).map(x=>x.id))
 stats.multicastOnly=[...new Set([...cache.values()].filter(c=>Date.now()-c.at<3600000)
  .flatMap(c=>[...c.multicast]))].filter(id=>!usable.has(id))
 stats.restricted=[...new Set(all.filter(x=>x.geo&&!all.some(y=>y.id===x.id&&(y.safe||y.http))).map(x=>x.id))]
 stats.matched=new Set(all.map(x=>x.id)).size
 stats.eligible=new Set(all.filter(x=>x.safe).map(x=>x.id)).size
 stats.http=new Set(all.filter(x=>x.http).map(x=>x.id)).size
 stats.errors=0
 let rules={}
 try{
  if(fs.existsSync('auto.json'))rules=JSON.parse(fs.readFileSync('auto.json','utf8'))||{}
 }catch{stats.errors++}
 const out=approved(all,rules)
 stats.approved=Object.keys(out).length
 stats.pending=[...new Set(all.filter(x=>(x.safe||x.http)&&!out[x.id]).map(x=>x.id))]
 const files=fs.existsSync('imports')?fs.readdirSync('imports',{withFileTypes:true})
  .filter(f=>f.isFile()&&/\.(m3u8?|json|txt)$/i.test(f.name)).map(f=>f.name).sort():[]
 for(const file of inbox.keys())if(!files.includes(file))inbox.delete(file)
 for(const file of files){
  try{
   const path='imports/'+file
   const stat=fs.statSync(path)
   if(stat.size>2097152)throw Error()
   const stamp=[stat.ino,stat.mtimeMs,stat.size,rules.until].join(':')
   if(inbox.get(file)?.stamp!==stamp){
    const data=parse(fs.readFileSync(path,'utf8'),rules.until,undefined,true)
    inbox.set(file,{stamp,out:data.out})
   }
  }catch{stats.errors++}
  for(const [id,line] of Object.entries(inbox.get(file)?.out||{}))merge(out,id,line)
 }
 stats.files=inbox.size
 return out
}

export function stationCandidates(rule,now=Date.now()){
 if(rule?.expand===false||!(Date.parse(rule?.until)>now))return []
 const blocked=new Set(),rows=new Map()
 for(const [region,list] of cache){
  if(now-list.at>=3600000)continue
  for(const known of list.items)blocked.add(known.url.href)
  for(const item of list.stations){
   const row=rows.get(item.url)||{...item,height:0,directories:[]}
   if(row.id!==item.id)blocked.add(item.url)
   if(rule.directories?.includes(region)&&!row.directories.includes(region))row.directories.push(region)
   rows.set(item.url,row)
  }
 }
 return [...rows.values()].filter(x=>x.directories.length&&!blocked.has(x.url))
}

export function candidates(){
 const rows=new Map()
 for(const x of merged()){
  if(!x.safe&&!x.http)continue
  try{external(x.url)}catch{continue}
  if(contradicts(x.id,x.url))continue
  const key=x.id+' '+x.url.href
  const row=rows.get(key)||{id:x.id,url:x.url.href,height:0,directories:[]}
  row.height=Math.max(row.height,x.height)
  if(!row.directories.includes(x.region))row.directories.push(x.region)
  rows.set(key,row)
 }
 return [...rows.values()]
}

// Evaluate saved scopes on each refresh. Never promote a discovered host to a
// permanent manual grant or extend its access to another directory.
export function permittedCandidates(items,rule,now=Date.now()){
 if(!(Date.parse(rule?.until)>now))return []
 const manual=new Set(rule.origins),excluded=new Set(rule.excluded)
 const scopes=new Set((rule.directories||[]).filter(k=>Object.hasOwn(directoryNames,k)))
 return items.filter(item=>{
  let url
  try{url=external(item.url)}catch{return false}
  if(excluded.has(url.origin)||contradicts(item.id,url))return false
  if(manual.has(url.origin))return true
  if(url.search&&!/^\?id=[a-z0-9_-]{1,40}$/i.test(url.search))return false
  return item.directories?.some(k=>scopes.has(k))
 })
}
export function matchProviders(items,rule,now=Date.now(),limit=6){
 const map={}
 const manual=new Set(rule?.origins)
 const urls=new Set(),seen=new Set(),diverse=[],other=[]
 const allowed=permittedCandidates(items,rule,now)
 const priority=x=>Number(manual.has(new URL(x.url).origin))
 for(const item of allowed.sort((a,b)=>priority(b)-priority(a)||(b.directories?.length||0)-(a.directories?.length||0)||b.height-a.height)){
  const url=new URL(item.url)
  const key=item.id+' '+url.hostname
  if(seen.has(key))other.push(item)
  else diverse.push(item)
  seen.add(key)
 }
 for(const item of [...diverse,...other]){
  const url=new URL(item.url)
  const key=item.id+' '+url.href
  if(urls.has(key))continue
  urls.add(key)
  const line={url:url.href,until:rule.until}
  if((rule.channelEdges===true||rule.regionalEdges===true)&&item.directories?.some(k=>Object.hasOwn(directoryNames,k)&&rule.directories?.includes(k))){
   line.channelEdge={id:item.id,excluded:rule.excluded||[],standard:rule.channelEdges===true,regional:rule.regionalEdges===true}
  }
  if(rule.autoEdges!==false&&autoEligible(url,item.id))line.autoEdge=item.id
  if(rule.anyEdge===true)line.anyEdge={excluded:rule.excluded||[]}
  if(rule.rotation?.[url.origin]?.length)line.rotation=rule.rotation[url.origin]
  if(rule.cdns?.[url.origin]?.length)line.origins=rule.cdns[url.origin]
  const head=map[item.id]
  if(!head)map[item.id]=line
  else if(head.url!==line.url){
   const others=head.alternates??=[]
   if(others.length<limit-1)others.push(line)
  }
 }
 return map
}
