import http from 'node:http'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
import {config,status} from "./monitor.mjs"
const types={html:'text/html; charset=utf-8',js:'text/javascript',jpg:'image/jpeg',m3u8:'application/vnd.apple.mpegurl',ts:'video/mp2t',zip:'application/zip'}
function file(r,path){
 if(!fs.existsSync(path)){r.writeHead(404).end();return}
 r.setHeader('content-type',types[path.split('.').pop()])
 fs.createReadStream(path).pipe(r)
}
const origin=http.createServer((q,r)=>{
 if(/^\/(main|720|1080)\d*\.(ts|m3u8)$/.test(q.url))file(r,'sample'+q.url)
 else r.writeHead(404).end()
})
await new Promise(resolve=>origin.listen(0,'127.0.0.1',resolve))
const demo='http://127.0.0.1:'+origin.address().port+'/main.m3u8'
const routes=new Map(),reverse=new Map()
function register(id,url){
 const key=id+" "+(config[id]?.url||"")+" "+url
 if(reverse.has(key))return reverse.get(key)
 if(routes.size>=30000){
 const first=routes.keys().next().value
 reverse.delete(routes.get(first).key);routes.delete(first)
 }
 const path='/stream/'+randomUUID()+(url.pathname.endsWith('.m3u8')?'.m3u8':'')
 routes.set(path,{id,url,key,source:config[id]?.url});reverse.set(key,path);return path
}
function active(id){
 const s=config[id]
 return id==='demo'||(s?.url?.startsWith('https://')&&Date.parse(s.until)>Date.now())
}
function playlist(id){
 return new URL(id==='demo'?demo:config[id].url)
}
http.createServer(async(q,r)=>{
 r.setHeader('X-Content-Type-Options','nosniff')
 r.setHeader('Content-Security-Policy',"connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'")
 r.setHeader('Cache-Control','no-store')
 const path=q.url.split("?")[0]
 if(q.method!=='GET')return r.writeHead(405).end()
 if(path==='/')return file(r,'public/index.html')
 if(['/wall.jpg','/hls.js'].includes(path))return file(r,'public'+path)
 if(path==='/api/status'){r.setHeader('content-type','application/json');return r.end(JSON.stringify(status()))}
 if(path==='/api'){
 r.setHeader('content-type','application/json')
 return r.end(JSON.stringify(Object.keys(config).filter(active)))
 }
 try{
 const match=path.match(/^\/live\/([a-z0-9]+)\.m3u8$/)
 const item=routes.get(path)
 const id=match?.[1]||item?.id
 if(!id||!active(id))return r.writeHead(404).end()
 const root=playlist(id),url=item?.url||root
 if((item&&item.source!==config[id]?.url)||root.origin!==url.origin)throw Error()
 const cancel=new AbortController()
 r.on('close',()=>cancel.abort())
 const headers={}
 if(/^bytes=\d+-\d*$/.test(q.headers.range))headers.Range=q.headers.range
 const up=await fetch(url,{redirect:'error',headers,signal:AbortSignal.any([cancel.signal,AbortSignal.timeout(20000)])})
 if(!up.ok){await up.body?.cancel();return r.writeHead(up.status).end()}
 const type=up.headers.get('content-type')||''
 if(match||url.pathname.endsWith('.m3u8')||/mpegurl/i.test(type)){
 const body=await up.text()
 if(!body.startsWith('#EXTM3U'))throw Error()
 function local(ref){
 const next=new URL(ref,url)
 if(next.origin!==root.origin||next.username||next.password)throw Error()
 return register(id,next)
 }
 const out=body.split(/\r?\n/).map(line=>line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_,ref)=>'URI="'+local(ref)+'"'):line.trim()?local(line.trim()):'').join('\n')
 r.setHeader('content-type',types.m3u8);return r.end(out)
 }
 r.setHeader('content-type',/^(video|audio)\//i.test(type)?type:'application/octet-stream')
 for(const h of ['content-range','accept-ranges'])if(up.headers.has(h))r.setHeader(h,up.headers.get(h))
 r.writeHead(up.status)
 await pipeline(Readable.fromWeb(up.body),r)
 }catch{if(!r.headersSent)r.writeHead(502);r.end()}
}).listen(process.env.PORT||3000,'0.0.0.0')
