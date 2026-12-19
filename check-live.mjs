// Test the site's guest route without exposing signed URLs or bypassing access controls.
import {mediaKind} from './media.mjs'
import {channels} from './directory.mjs'
const site=new URL('http://127.0.0.1:'+(process.env.PORT||3000))
async function read(url,part=false){
 if(url.origin!==site.origin||url.username||url.password||!/^\/(api|live|mobile|buffer|quality|stream|video)\//.test(url.pathname))throw Error('非站内资源')
 const r=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:'error',headers:part?{Range:'bytes=0-65535'}:{}})
 if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status)}
 const chunks=[]
 let size=0
 for await(const bytes of r.body){
  chunks.push(bytes)
  size+=bytes.length
  if(part&&size>=65536)break
  if(size>4194304)throw Error('清单过大')
 }
 return Buffer.concat(chunks)
}
async function check(id){
 let url=new URL((mobile?'/mobile/':'/live/')+id+'.m3u8',site)
 for(let i=0;i<4;i++){
  const text=(await read(url)).toString().trim()
  if(!text.startsWith('#EXTM3U'))throw Error('清单无效')
  const paths=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'))
  if(!paths.length)throw Error('无可读分片')
  if(text.includes('#EXTINF:')){
   const data=await read(new URL(paths.at(-1),url),true)
   return mediaKind(data,text)
  }
  url=new URL(paths[0],url)
 }
 throw Error('嵌套过深')
}
const snapshot=JSON.parse((await read(new URL('/api/status',site))).toString())
const args=process.argv.slice(2)
const mobile=args.includes('--mobile')
const locals=new Set(channels.filter(c=>[3,6].includes(c[3])).map(c=>c[0]))
const selected=args.filter(x=>x!=='--mobile')
const queue=snapshot.channels.filter(c=>!selected.length||selected.includes(c.id)||selected.includes('--local')&&locals.has(c.id))
const total=queue.length
let ok=0,locked=0
await Promise.all([0,1].map(async()=>{
 while(queue.length){
  const row=queue.shift(),name=channels.find(c=>c[0]===row.id)?.[2]
  let result
  if(row.state==='locked'){locked++;result='需要观看权限'}
  else if(['online','fallback','unstable'].includes(row.state)){
   try{result='分片通过 '+await check(row.id);ok++}
   catch(e){result='站内取流失败 '+(e.name==='TimeoutError'?'超时':e.message.slice(0,45))}
  }else result=row.reason||row.state
  console.log(row.id,name,result)
 }
}))
console.log('共 '+total+' 台，分片通过 '+ok+' 台，权限限制 '+locked+' 台，其余 '+(total-ok-locked)+' 台。')
if(!total||ok+locked!==total)process.exitCode=1
