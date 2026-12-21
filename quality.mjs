import fs from 'node:fs'
import {checkTarget} from './network.mjs'
const hdURL=process.env.TV_HD_URL||'http://hd:8766'
const sizes=[1080,720,540,360]
const rates={1080:5500000,720:2900000,540:1600000,360:850000}
export function variants(body,base,source,all=false){
 const levels=new Map()
 for(const m of body.matchAll(/#EXT-X-STREAM-INF:([^\n]+)\r?\n([^#\r\n]+)/g)){
  const attrs=m[1],size=attrs.match(/RESOLUTION=(\d+)x(\d+)/)
  if(/(?:^|,)AUDIO=/.test(attrs)||!size)continue
  const height=Number(size[2]),width=Number(size[1])
  const bandwidth=Number(attrs.match(/(?:^|,)BANDWIDTH=(\d+)/)?.[1])
  if(!height||!width||height>4320||width>8192||!bandwidth)continue
  try{
   const url=checkTarget(source,new URL(m[2].trim(),base))
   const key=all?url.href:height
   const current=levels.get(key)
   if(!current||!all&&current.bandwidth>bandwidth)levels.set(key,{height,width,bandwidth,url,avc:!attrs.includes('CODECS=')||/avc[13]/i.test(attrs)})
  }catch{}
 }
 // Identical media URIs cannot provide distinct renditions or redundancy.
 const seen=new Set()
 return [...levels.values()].sort((a,b)=>Number(b.avc)-Number(a.avc)||b.height-a.height||a.bandwidth-b.bandwidth)
  .filter(x=>{
   if(seen.has(x.url.href))return false
   seen.add(x.url.href)
   return true
  })
}
export function corresponding(part,list){
 return list.find(x=>{
  if(Math.abs(x.duration-part.duration)>0.15)return false
  if(Number.isFinite(x.date)&&Number.isFinite(part.date))return Math.abs(x.date-part.date)<=150
  return x.seq===part.seq
 })
}
export async function ladder(row){
 if(!row)return []
 const levels=new Map()
 for(const x of row.native||[])if(x.avc===row.baseLevel?.avc&&(!levels.has(x.height)||x===row.baseLevel))levels.set(x.height,x)
 if(fs.existsSync('private/hd.enabled')){
  try{
   const response=await fetch(hdURL+'/probe',{method:'POST',body:row.data,signal:AbortSignal.timeout(1500),redirect:'error'})
   if(response.ok){
    const {height,width,codec_name,audio}=await response.json()
    if((codec_name==='hevc'||audio&&audio!=='aac')&&height&&width){
     return sizes.filter(h=>h<=height&&h<=1080).reverse().map(h=>({
      height:h,width:2*Math.round(width*h/height/2),bandwidth:rates[h],compat:true,audioOnly:codec_name==='h264'&&height===h&&h!==360
     }))
    }
    if(height&&width){
     if(!levels.has(height))levels.set(height,{height,width,bandwidth:rates[height]||Math.max(700000,Math.round(width*height*3))})
     // This rendition is already in the relay. No native refetch or encode.
     if(codec_name==='h264'&&(!row.baseLevel||height===row.baseLevel.height)){
      levels.set(height,{...levels.get(height),direct:true,origin:row.origin})
     }
     if(process.env.TV_HD_COMPAT_ONLY!=='1'){
      for(const h of sizes)if(h<height&&!levels.has(h)){
       levels.set(h,{height:h,width:2*Math.round(width*h/height/2),bandwidth:rates[h]})
      }
     }else if(height>=1080&&!levels.has(540)){
      levels.set(540,{height:540,width:2*Math.round(width*540/height/2),bandwidth:rates[540]})
     }
    }
   }
  }catch{}
 }
 return [...levels.values()].sort((a,b)=>a.bandwidth-b.bandwidth)
}
export function master(id,levels,translate,force=false){
 if(levels.length<2&&!translate&&!force)return
 const lines=['#EXTM3U','#EXT-X-VERSION:6']
 if(translate)lines.push('#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="zh",NAME="简体中文 · 自动翻译",LANGUAGE="zh-Hans",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="/sub/'+id+'.m3u8"')
 const fast=levels.find(l=>l.direct&&l.height<=1080&&l.bandwidth<=6500000)
 const ordered=fast?[fast,...levels.filter(l=>l!==fast)]:levels
 for(const l of levels.length>(force?0:1)?ordered:[{bandwidth:5000000}]){
  lines.push('#EXT-X-STREAM-INF:BANDWIDTH='+l.bandwidth+(l.height?',RESOLUTION='+l.width+'x'+l.height:'')+(translate?',SUBTITLES="zh"':''),
   l.height?'/quality/'+id+'/'+l.height+'.m3u8':'/video/'+id+'.m3u8')
 }
 return lines.join('\n')+'\n'
}
// Coalesce requests across viewers. A failed conversion must not evict the
// baseline TS segment, which remains available at exactly the same time.
const cache=new Map()
let bytes=0
export function release(part){
 for(const [key,item] of cache)if(item.part===part){bytes-=item.size;cache.delete(key)}
}
export async function rendition(part,height,loadNative,compat=false){
 if(!height||!compat&&height===part.baseLevel?.height)return part.data
 const key=part.key+'/'+height+(compat?'/avc':'')
 if(cache.has(key))return cache.get(key).promise
 if(cache.size>=48)return compat?null:part.data
 const item={part,size:0}
 cache.set(key,item)
 item.promise=(async()=>{
  const candidates=compat?[]:part.native?.filter(x=>x.height===height&&x.avc===part.baseLevel?.avc)||[]
  for(const native of candidates.slice(0,2)){
   try{return await loadNative(part,native)}catch(e){
    if(['HTTP 401','HTTP 403','HTTP 451','region','blocked','cdn'].includes(e.message))break
   }
  }
  if(!sizes.includes(height)||!fs.existsSync('private/hd.enabled'))throw Error()
  const response=await fetch(hdURL+'/'+height,{method:'POST',body:part.data,redirect:'error',signal:AbortSignal.timeout(compat?8500:4700)})
  if(!response.ok)throw Error()
  const data=Buffer.from(await response.arrayBuffer())
  if(data[0]!==71||data[188]!==71||data.length%188)throw Error()
  return data
 })().then(data=>{
  if(cache.get(key)===item){
   if(bytes+data.length>64*1024*1024)cache.delete(key)
   else {item.size=data.length;bytes+=data.length}
  }
  return data
 }).catch(()=>{cache.delete(key);return compat?null:part.data})
 return item.promise
}
