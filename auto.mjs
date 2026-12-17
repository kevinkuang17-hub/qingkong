import fs from 'node:fs'
import {matchMeta,parse} from './sources.mjs'

const regions=['cn','hk','mo']
const cache=new Map()
let nextRun=0,fetching=false
export const stats={directories:0,matched:0,eligible:0,files:0,errors:0,checked:0,pending:[],approved:0}
export function catalog(text){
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
  const allowed=!url.username&&!url.password&&!url.hash&&!/geo-blocked|not available|offline/i.test(info)&&url.pathname.endsWith('.m3u8')
  result.push({id,url,safe:allowed&&url.protocol==='https:',http:allowed&&url.protocol==='http:',height:Number(info.match(/\((\d+)p\)/)?.[1]||0)})
 }
 return result
}
export async function discover(get){
 if(fetching||Date.now()<nextRun)return
 fetching=true
 try{
  const results=await Promise.allSettled(regions.map(async region=>{
   const body=await get('https://iptv-org.github.io/iptv/countries/'+region+'.m3u',AbortSignal.timeout(10000))
   cache.set(region,{at:Date.now(),items:catalog(body)})
  }))
  stats.directories=results.filter(r=>r.status==='fulfilled').length
  stats.checked=Date.now()
  nextRun=stats.checked+(stats.directories===regions.length?900000:60000)
  console.log('catalog refresh',stats.directories,'/',regions.length)
 }finally{fetching=false}
}

export function approved(items,rules,now=Date.now()){
 const out={}
 for(const {id,url,safe} of items.filter(x=>x.safe).sort((a,b)=>b.height-a.height)){
  const rule=rules[id]
  if(!safe||out[id]||!rule||!(Date.parse(rule.until)>now)||!Array.isArray(rule.prefixes))continue
  if(rule.prefixes.some(prefix=>typeof prefix==='string'&&prefix.endsWith('/')&&url.href.startsWith(prefix))){
   out[id]={url:url.href,until:rule.until}
  }
 }
 return out
}

const inbox=new Map()
export function automatic(){
 const all=[...cache.values()].filter(c=>Date.now()-c.at<3600000).flatMap(c=>c.items)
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
  .filter(f=>f.isFile()&&/\.(m3u8?|json)$/i.test(f.name)).map(f=>f.name).sort():[]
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
  Object.assign(out,inbox.get(file)?.out)
 }
 stats.files=inbox.size
 return out
}

export function candidates(){
 return [...cache.values()].filter(c=>Date.now()-c.at<3600000).flatMap(c=>c.items)
  .filter(x=>x.safe||x.http).map(x=>({id:x.id,url:x.url.href,height:x.height}))
}

// An administrator approves whole provider origins once, never arbitrary URLs.
export function matchProviders(items,rule,now=Date.now()){
 const map={}
 if(!(Date.parse(rule?.until)>now))return map
 const allowed=new Set(rule.origins)
 for(const item of [...items].sort((a,b)=>b.height-a.height)){
  const url=new URL(item.url)
  if(!allowed.has(url.origin))continue
  const line={url:url.href,until:rule.until}
  if(rule.rotation?.[url.origin]?.length)line.rotation=rule.rotation[url.origin]
  if(rule.cdns?.[url.origin]?.length)line.origins=rule.cdns[url.origin]
  const head=map[item.id]
  if(!head)map[item.id]=line
  else if(head.url!==line.url){
   const others=head.alternates??=[]
   if(others.length<5&&!others.some(x=>x.url===line.url))others.push(line)
  }
 }
 return map
}
