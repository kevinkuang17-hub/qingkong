import {viewer,login,pair} from './accounts.mjs'
import http from 'node:http'
import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
import {baseURL,directory,m3u,groups,channels} from './directory.mjs'
import {feedPath} from './feeds.mjs'
import {stationPlaylist,request,permitted,readText} from './network.mjs'
import {admin} from './management.mjs'
import {captionStatus,relay,continuous,bufferPart,reserve,supportsCaptions,registerAudioSub,audioSubManifest} from './relay.mjs'
import {published,config,status,startMonitor,retryOffline,report,fail,poolsById,saveOrder,touchActivity} from "./monitor.mjs"
import {releases,webRelease} from './releases.mjs'
import {appleProject,signedProfile,webClip} from './ios.mjs'
const base=baseURL()
function siteOrigin(q){
 if(base)return base
 const host=String(q.headers.host||'').trim()
 if(/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?$/i.test(host))return 'https://'+host
 return ''
}

let swiftProject
const ipaPath='mobile/distribution/Qingkong-unsigned.ipa'
const ipaHash=fs.existsSync(ipaPath)?createHash('sha256').update(fs.readFileSync(ipaPath)).digest('hex'):null
const types={png:'image/png',svg:'image/svg+xml',css:'text/css; charset=utf-8',ipa:'application/octet-stream',apk:"application/vnd.android.package-archive",m4s:'video/iso.segment',mp4:'video/mp4',html:'text/html; charset=utf-8',js:'text/javascript',jpg:'image/jpeg',m3u8:'application/vnd.apple.mpegurl',ts:'video/mp2t',zip:'application/zip'}
function file(r,path,head=false,q=null,cache=false){
 if(!fs.existsSync(path)){r.writeHead(404).end();return}
 const stat=fs.statSync(path)
 if(cache){
  const etag='W/"'+stat.size.toString(16)+'-'+Math.floor(stat.mtimeMs).toString(16)+'"'
  r.setHeader('Cache-Control','public, max-age=86400')
  r.setHeader('ETag',etag)
  if(q?.headers['if-none-match']===etag)return r.writeHead(304).end()
 }
 r.setHeader('content-type',types[path.split('.').pop()]||'application/octet-stream')
 r.setHeader('content-length',stat.size)
 if(head)return r.end()
 fs.createReadStream(path).on('error',()=>r.destroy()).pipe(r)
}
const origin=http.createServer((q,r)=>{
 const input=feedPath(q.url.split('?')[0])
 if(input)return file(r,input)
 if(/^\/(main|720|1080)\d*\.(ts|m3u8)$/.test(q.url))file(r,'sample'+q.url)
 else r.writeHead(404).end()
})
await new Promise(resolve=>origin.listen(0,'127.0.0.1',resolve))
const demo='http://127.0.0.1:'+origin.address().port+'/main.m3u8'
const release=webRelease()
const webBuild=createHash('sha256').update(fs.readFileSync('public/index.html')).digest('hex')
startMonitor(new URL(demo).origin,id=>viewer({headers:{}}).allow(id))
const routes=new Map(),reverse=new Map()
function register(id,url,edge){
 const key=id+" "+(edge||"")+" "+(config[id]?.url||"")+" "+url
 if(reverse.has(key))return reverse.get(key)
 if(routes.size>=30000){
 const first=routes.keys().next().value
 reverse.delete(routes.get(first).key);routes.delete(first)
 }
 const path='/stream/'+randomUUID()+(url.pathname.endsWith('.m3u8')?'.m3u8':'')
 routes.set(path,{id,url,key,edge,source:config[id]?.url});reverse.set(key,path);return path
}
function active(id){
 const s=config[id]
 return id==='demo'||((s?.own||/^https?:/.test(s?.url))&&published(id))
}
function playlist(id){
 return new URL(id==='demo'?demo:config[id].url)
}
const web=http.createServer(async(q,r)=>{
 r.setHeader('X-Content-Type-Options','nosniff')
 r.setHeader('Content-Security-Policy',"connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'")
 r.setHeader('Cache-Control','no-store')
 const path=q.url.split("?")[0]
 // Wake monitor only on real viewer/admin/playback traffic, never on Docker's /api healthcheck or random bots.
 if(path==='/api/status'||path==='/api/channels'||path==='/api/manage'||path.startsWith('/live/')||path.startsWith('/buffer/')||path==='/live.m3u'||path==='/playlist.m3u')touchActivity()
 if(path==='/api/manage')return admin(q,r,report,()=>{const data=status();for(const c of data.channels)c.reserve=reserve(c.id);return data},retryOffline)
 if(path==='/api/pair')return pair(q,r,base)
 if(path==='/pair'||path==='/pair.js'){
  r.setHeader('Referrer-Policy','no-referrer')
  r.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
  return file(r,path==='/pair'?'public/pair.html':'public/pair.js',false,q,path==='/pair.js')
 }
 if(path==='/api/session')return login(q,r)
 const user=viewer(q,path==='/api/status'||path==='/api/channels'?r:null)
 const accessible=id=>user.allow(id)&&active(id)
 if(q.method!=='GET'&&!(q.method==='HEAD'&&/^\/(?:live|mobile|safe|select|quality|video|buffer|stream|apps)\//.test(path)))return r.writeHead(405).end()
 if(path==='/api/version'){
  r.setHeader('Content-Type','application/json')
  return r.end(JSON.stringify({...release,year:new Date().getUTCFullYear()}))
 }
 if(path==='/credits.js'||path==='/credits.css')return file(r,'public'+path,false,q,true)
 if(path==='/apps')return file(r,'public/apps.html')
 if(path==='/apps.js'||path==='/qr.js')return file(r,'public'+path,false,q,true)
 if(path==='/apps/ios')return file(r,'public/install.html')
 if(path==='/apps/install.js')return file(r,'public/install.js',false,q,true)
 if(path==='/apps/Qingkong.mobileconfig'){
  const origin=siteOrigin(q)
  const signed=signedProfile(origin)
  const xml=!signed&&webClip(origin)
  const payload=signed||(xml?Buffer.from(xml,'utf8'):null)
  if(!payload)return r.writeHead(404).end()
  r.setHeader('Content-Type','application/x-apple-aspen-config; charset=utf-8')
  r.setHeader('Content-Disposition','inline; filename="Qingkong.mobileconfig"')
  r.setHeader('Content-Length',payload.length)
  return q.method==='HEAD'?r.end():r.end(payload)
 }
 if(path==='/apps/ios.ipa'){
  r.setHeader('Content-Disposition','attachment; filename="Qingkong-unsigned.ipa"')
  return file(r,ipaPath,q.method==='HEAD')
 }
 if(path==='/apps/ios.zip'){
  swiftProject??=appleProject(siteOrigin(q))
  if(!swiftProject)return r.writeHead(404).end()
  r.setHeader('Content-Disposition','attachment; filename="Qingkong-iOS.zip"')
  r.setHeader('Content-Type','application/zip')
  r.setHeader('Content-Length',swiftProject.length)
  return q.method==='HEAD'?r.end():r.end(swiftProject)
 }
 if(path==='/apps/android.apk'){
  r.setHeader('Content-Disposition','attachment; filename="qingkong.apk"')
  return file(r,'private/mobile/android.apk',q.method==='HEAD')
 }
 if(path==='/api/apps'){
  const origin=siteOrigin(q)
  swiftProject??=appleProject(origin)
  const signed=!!signedProfile(origin)
  const hasProfile=signed||!!webClip(origin)
  r.setHeader('Content-Type','application/json')
  return r.end(JSON.stringify({...releases(),profile:hasProfile?origin:null,profileSigned:signed,ipa:ipaHash,project:!!swiftProject}))
 }
 if(path==='/admin'||path==='/admin/'){
  r.setHeader('X-Frame-Options','DENY')
  r.setHeader('Referrer-Policy','no-referrer')
  r.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  return file(r,'public/admin.html')
 }
 if(path==='/admin.js'||path==='/admin.css')return file(r,'public'+path,false,q,true)
 if(path==='/')return file(r,'public/index.html')
 if(['/logo.svg','/touch.png','/wall.jpg','/hls.js'].includes(path))return file(r,'public'+path,false,q,true)
 if(path==='/channels.js'){
  r.setHeader('content-type','text/javascript; charset=utf-8')
  return r.end('const groups='+JSON.stringify([...groups,'全部','☆ 收藏'])+',channels='+JSON.stringify(channels))
 }
 if(path==='/api/channels'||path==='/live.m3u'){
  const snapshot=status()
  const versions=new Map(snapshot.channels.map(c=>[c.id,c.version]))
  const rows=directory(snapshot,accessible,base).filter(x=>user.allow(x.id)).map(x=>({...x,version:versions.get(x.id),qualities:reserve(x.id)?.levels||[]}))
  if(path==='/live.m3u'){
   r.setHeader('content-type','audio/x-mpegurl; charset=utf-8')
   r.setHeader('content-disposition','attachment; filename="qingkong.m3u"')
   return r.end(m3u(rows))
  }
  r.setHeader('content-type','application/json; charset=utf-8')
  const {androidBuild,iosBuild}=releases()
  return r.end(JSON.stringify({androidBuild,iosBuild,viewer:user.name,total:rows.length,available:rows.filter(c=>c.available).length,channels:rows}))
 }
 if(path==='/api/status'){r.setHeader('X-Qingkong-Build',webBuild);r.setHeader('content-type','application/json');const snapshot=status();const compact=q.url.includes('?compact=1');snapshot.channels=snapshot.channels.map(c=>user.allow(c.id)?{...(compact?{id:c.id,state:c.state,version:c.version,reason:c.reason}:c),captions:captionStatus(c.id),continuous:continuous(c.id,poolsById)}:{id:c.id,state:'locked'});return r.end(JSON.stringify(compact?{warming:snapshot.warming,viewer:user.name,channels:snapshot.channels,additions:snapshot.additions}:snapshot))}
 if(path==='/api'){
 r.setHeader('content-type','application/json')
 return r.end(JSON.stringify(Object.keys(config).filter(accessible)))
 }
 let source,id
 try{
 if(path.startsWith('/buffer/'))return await bufferPart(path,poolsById,user.allow,r,q.headers.range)
 const match=path.match(/^\/(?:live|mobile|safe|video|sub)\/([a-z0-9]+)\.m3u8$/)||path.match(/^\/(?:quality|select)\/([a-z0-9]+)\/(\d{2,4})\.m3u8$/)
 const item=routes.get(path)
 id=match?.[1]||item?.id
 if(!id||!user.allow(id)||(!active(id)&&!(match&&continuous(id,poolsById))))return r.writeHead(404).end()
 source=id==='demo'?{own:true,url:demo}:config[id]
 if(match&&id!=='demo'){
  const mode=path.split('/')[1]
  const manifest=await relay(id,mode,source,poolsById,Number(match[2]||0))
  if(manifest){r.setHeader('Content-Type',types.m3u8);return r.end(manifest)}
  if(mode==='sub'){
   const sub=await audioSubManifest(id,poolsById)
   if(sub){r.setHeader('Content-Type',types.m3u8);return r.end(sub)}
   return r.writeHead(404).end()
  }
  if(!source)return r.writeHead(404).end()
 }
 const root=playlist(id),url=item?.url||root
 const scoped=item?.edge?{...source,edge:item.edge}:source
 if((item&&item.source!==config[id]?.url)||!permitted(scoped,url))return r.writeHead(404).end()
 const cancel=new AbortController()
 r.on('close',()=>cancel.abort())
 const headers={}
 if(/^bytes=\d+-\d*$/.test(q.headers.range))headers.Range=q.headers.range
 const options={source:scoped,own:source.own,headers,signal:AbortSignal.any([cancel.signal,AbortSignal.timeout(20000)])}
 let up
 const entry=match&&source.entry
 if(entry&&entry.expires>Date.now()){
  try{
   up=await request(entry.url,{...options,source:{...source,edge:entry.edge}})
  }catch(e){
   if(options.signal.aborted)throw e
   entry.expires=0
  }
 }
 up??=await request(url,options)
 if(!up.ok){await up.body?.cancel();return r.writeHead(up.status).end()}
 const type=up.headers.get('content-type')||''
 const base=new URL(up.url||url)
 if((/text\/vtt/i.test(type)||base.pathname.endsWith('.vtt')||url.pathname.endsWith('.vtt'))&&fs.existsSync('private/captions.enabled')){
  const vttBody=await readText(up,524288)
  let out=vttBody
  if(vttBody.trimStart().startsWith('WEBVTT')){
   try{
    const tr=await fetch((process.env.TV_CAPTION_URL||'http://captions:8765/translate').replace(/\/translate$/,'/translate-vtt'),{
     method:'POST',body:vttBody,redirect:'error',signal:AbortSignal.timeout(2500)
    })
    if(tr.ok)out=await tr.text()
   }catch{}
  }
  r.setHeader('content-type','text/vtt; charset=utf-8')
  return r.end(out)
 }
 if(match||up.edge===base.href||base.pathname.endsWith('.m3u8')||url.pathname.endsWith('.m3u8')||/mpegurl/i.test(type)){
 const body=(await readText(up)).trim()
 if(!body.startsWith('#EXTM3U'))throw Error()
 const policy=stationPlaylist(up.edge?{...source,edge:up.edge}:source,base,body)
 function local(ref){
 const next=new URL(ref,base)
 if(!permitted(policy,next)||config[id]&&config[id].url!==source.url)throw Error()
 return register(id,next,policy.edge)
 }
 let out=body.split(/\r?\n/).map(line=>line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_,ref)=>'URI="'+local(ref)+'"'):line.trim()?local(line.trim()):'').join('\n')
 if(match&&id!=='demo'&&body.includes('#EXT-X-STREAM-INF:')&&!body.includes('TYPE=SUBTITLES')&&supportsCaptions(id)&&fs.existsSync('private/captions.enabled')){
  const audioRef=body.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI="([^"]+)"/)?.[1]||body.split(/\r?\n/).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'))
  if(audioRef){
   try{
    const audioUrl=new URL(audioRef,base)
    if(permitted(policy,audioUrl)){
     registerAudioSub(id,audioUrl,policy)
     const subLine='#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="zh",NAME="简体中文 · 自动翻译",LANGUAGE="zh-Hans",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="/sub/'+id+'.m3u8"'
     out=out.replace('#EXTM3U','#EXTM3U\n'+subLine).replace(/^#EXT-X-STREAM-INF:([^\r\n]+)/gm,(m,a)=>a.includes('SUBTITLES=')?m:m+',SUBTITLES="zh"')
    }
   }catch{}
  }
 }
 r.setHeader('content-type',types.m3u8);return r.end(out)
 }
 r.setHeader('content-type',/^(video|audio)\//i.test(type)?type:'application/octet-stream')
 for(const h of ['content-length','content-range','accept-ranges'])if(up.headers.has(h))r.setHeader(h,up.headers.get(h))
 r.writeHead(up.status)
 if(q.method==='HEAD'){await up.body.cancel();return r.end()}
 await pipeline(Readable.fromWeb(up.body),r)
 }catch(e){if(!r.destroyed&&e.name!=='AbortError'){if(source?.entry)source.entry.expires=0;fail(id,source)};if(!r.headersSent)r.writeHead(502);r.end()}
}).listen(process.env.PORT||3000,'0.0.0.0')
function gracefulExit(){
 try{saveOrder()}catch{}
 web.close(()=>process.exit(0))
 setTimeout(()=>process.exit(0),3000).unref()
}
process.on('SIGTERM',gracefulExit)
process.on('SIGINT',gracefulExit)
