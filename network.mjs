import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import {BlockList,isIP} from 'node:net'
import {Readable} from 'node:stream'
const blocked=new BlockList()
for(const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3','168.63.129.16/32']){
 const [ip,bits]=cidr.split('/')
 blocked.addSubnet(ip,Number(bits))
}
export function external(value){
 const u=new URL(value)
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash||u.hostname.startsWith('[')||blocked.check(u.hostname)||/^(localhost|.*\.localhost)\.?$/i.test(u.hostname))throw Error('blocked')
 return u
}
function lookup(name,opts,done){
 dns.lookup(name,{family:4,all:true},(err,ips)=>{
  if(err)return done(err)
  const list=ips.filter(x=>isIP(x.address)===4&&!blocked.check(x.address))
  if(!list.length)return done(Error('blocked'))
  if(opts.all)return done(null,list)
  done(null,list[0].address,4)
 })
}
// Only the original directory entry can delegate a channel to a rotating edge.
// Never persist a newly seen host or extend trust to unrelated requests.
const channel=p=>p.match(/^\/live\/(cctv\d{1,2})(?:hd|md|sd)?\.m3u8$/i)?.[1]?.toLowerCase()
// Reject explicit cross-channel redirects even on manually trusted origins.
export function contradicts(id,url){
 if(!id)return false
 const cctv=/^cctv\d+$/.test(id)
 if(!cctv&&!regionalCodes.has(id))return false
 if(/\/mkt\.m3u8$/i.test(url.pathname))return true
 const declared=channel(url.pathname)
 if(declared)return declared!==id
 const code=url.pathname.match(/^\/(?:app)?live\/([a-z]+)\.m3u8$/i)?.[1]?.toLowerCase()
 if(!code)return false
 for(const [station,key] of regionalCodes){
  if([key,key+'sd',key+'hd',key+'md'].includes(code))return station!==id
 }
 return false
}
export function autoEligible(root,id){
 return isIP(root.hostname)===4&&root.protocol==='http:'&&root.port==='82'&&channel(root.pathname)===id&&!!id
}
const codes=new Map([['gdsports',['gdty']],['gdzj',['gdzj']],['jade',['fct','fct2','fct4k']],['pearl',['mzt']]])
// A directory may rotate an edge, but never delegate another station.
const regionalCodes=new Map(Object.entries({
 gdtv:'gdws',sztv:'szws',gdbay:'nfws',hunan:'hnws',beijing:'bjws',dragon:'dfws',jiangsu:'jsws',
 zhejiang:'zjws',sichuan:'scws',hubei:'hbws',heilongjiang:'hljws',anhui:'ahws',guangxi:'gxws',
 guizhou:'gzws',henan:'haws',jiangxi:'jxws',liaoning:'lnws',qinghai:'qhws',shandong:'sdws',
 tianjin:'tjws',yunnan:'ynws',southeast:'dnws',sansha:'ssws',xiamen:'xmws',
 gxnews:'gxxw',gxworld:'gxgj',hnent:'hnyl'
}))
const shortCodes=new Map(Object.entries({macau:'asam',tdmsat:'as',hoytv:'hoy2',phoenix:'fhzw',phoenixnews:'fhzx',phoenixhk:'fhhk',viutv:'viu'}))
// Single-variant regional playlists can carry the original hostname and
// exact station path in their CDN route. Bind both, never trust a whole CDN.
function mirror(root,target,id){
 return ['nnfilm','asnews'].includes(id)&&!root.port&&!root.search&&!isIP(root.hostname)&&
  /^\/[a-z0-9_-]+\/[a-z0-9_-]+\.m3u8$/i.test(root.pathname)&&
  !target.port&&target.protocol===root.protocol&&/^[0-9a-f]{32}\.livehwc4\.com$/.test(target.hostname)&&
  target.pathname==='/'+root.hostname+root.pathname
}
function regionalStation(root,target,id){
 if(mirror(root,target,id))return true
 if(id==='fzlife'||id==='fzkids'){
  const path='/video/s10001-fztv-'+(id==='fzlife'?'3':'4')+'/index.m3u8'
  return root.protocol==='http:'&&target.protocol==='https:'&&!root.port&&!target.port&&
   !root.search&&!target.search&&root.hostname===target.hostname&&!isIP(root.hostname)&&
   root.pathname===path&&target.pathname===path
 }
 const short=shortCodes.get(id)
 if(short)return !root.search&&!root.port&&/^\/[A-Za-z0-9]{5}$/.test(root.pathname)&&
  target.protocol==='https:'&&!target.port&&!isIP(target.hostname)&&target.hostname.includes('.')&&
  ([`/163189/${short}`,`/163189/${short}/`].includes(target.pathname)||id==='hoytv'&&target.pathname==='/163189/hoy')
 const code=regionalCodes.get(id)
 if(!code||root.protocol!=='http:'||target.protocol!=='http:'||isIP(root.hostname)!==4||isIP(target.hostname)!==4)return false
 const name=root.pathname.match(/^\/live\/([a-z]+)\.m3u8$/)?.[1]
 if(root.search||![code,code+'hd'].includes(name))return false
 const folder=target.port==='88'?'applive':'live'
 const validPort=!root.port&&['82','88'].includes(target.port)||root.port==='82'&&target.port==='81'
 return validPort&&['','hd','sd','md'].some(q=>target.pathname===`/${folder}/${code}${q}.m3u8`)
}
function sameStation(root,target,id){
 if(root.search)return false
 if(/^cctv\d{1,2}$/.test(id)&&root.protocol==='http:'&&target.protocol==='http:'&&isIP(root.hostname)===4&&isIP(target.hostname)===4){
  if(!root.port&&target.port==='82')return channel(root.pathname)===id&&channel(target.pathname)===id
  return root.port==='8181'&&target.port==='88'&&root.pathname==='/720p/'+id+'.m3u8'&&target.pathname==='/applive/'+id+'.m3u8'
 }
 const code=target.pathname.match(/^\/163189\/([a-z0-9]+)\/?$/)?.[1]
 return !root.port&&/^\/[A-Za-z0-9]{5}$/.test(root.pathname)&&target.protocol==='https:'&&!target.port&&
  !isIP(target.hostname)&&target.hostname.includes('.')&&codes.get(id)?.includes(code)
}
function scopedPath(target,u){
 if(/^\/video\/s10001-fztv-[34]\/index\.m3u8$/.test(target.pathname)){
  const folder=target.pathname.slice(0,-10)
  return !u.search&&u.pathname.startsWith(folder)&&(u.pathname===target.pathname||
   /^\d{8}\/ts\/\d{4}\/\d{10,16}(?:@\[duration\])?\.ts$/.test(u.pathname.slice(folder.length)))
 }
 if(/^[0-9a-f]{32}\.livehwc4\.com$/.test(target.hostname)&&target.pathname.endsWith('.m3u8')){
  const playlist=u.pathname===target.pathname
  const prefix=target.pathname.slice(0,-5)+'_'
  if(!playlist&&!(u.pathname.startsWith(prefix)&&/^\d{1,18}\.ts$/.test(u.pathname.slice(prefix.length))))return false
  const keys=playlist?['sub_m3u8','edge_slice','user_session_id']:['vhost','edge_slice']
  const params=u.searchParams
  return [...params].every(([k,v])=>keys.includes(k)&&params.getAll(k).length===1&&
    (k==='vhost'?v===target.pathname.split('/')[1]:/^[\w.-]{1,128}$/.test(v)))
 }
 if(u.pathname===target.pathname)return true
 if(target.pathname.endsWith('.m3u8'))return u.pathname.startsWith(target.pathname.slice(0,-5)+'/')&&!/%|\\/.test(u.pathname)
 const key=target.pathname.split('/')[2],params=u.searchParams
 if(/^\/api\/[a-z0-9]+\/\d{1,18}$/.test(u.pathname)&&u.pathname.split('/')[2]===key&&!u.search)return true
 return u.pathname==='/api'&&params.size===2&&params.get('h')===key&&/^[A-Za-z0-9_.=-]{8,2048}$/.test(params.get('u')||'')
}
export function edgeScope(s,target){
 const root=new URL(s.url)
 if(s.channelEdge&&!s.own){
  if(s.channelEdge.excluded.includes(target.origin))return
  if(s.channelId&&s.channelId!==s.channelEdge.id)return
  if((s.channelEdge.standard!==false&&sameStation(root,target,s.channelEdge.id))||
     (s.channelEdge.regional&&regionalStation(root,target,s.channelEdge.id))){
   external(target)
   return target.origin+target.pathname
  }
 }
 if((!s.rotation&&!s.autoEdge)||s.own||isIP(target.hostname)!==4||target.username||target.password)return
 if(!channel(root.pathname)||channel(root.pathname)!==channel(target.pathname))return
 const automatic=s.autoEdge&&autoEligible(root,s.autoEdge)&&target.protocol===root.protocol&&target.port==='81'
 if(!automatic&&!s.rotation?.some(v=>{
  const seed=new URL(v)
  return s.origins?.includes(v)&&isIP(seed.hostname)===4&&seed.protocol===target.protocol&&seed.port===target.port
 }))return
 external(target)
 return target.origin+target.pathname
}
export function permitted(s,u){
 if(u.username||u.password)return false
 const root=new URL(s.url)
 if(s.own)return u.origin===root.origin&&u.pathname.startsWith(new URL('.',root).pathname)
 if(s.edge&&(s.rotation||s.autoEdge||s.channelEdge)){
  const target=new URL(s.edge)
  if(edgeScope(s,target)&&u.origin===target.origin&&scopedPath(target,u))return true
 }
 if(s.anyEdge){
  if(root.protocol==='https:'&&u.protocol==='http:')return false
  if(s.anyEdge.excluded?.includes(u.origin))return false
  try{external(u);return true}catch{return false}
 }
 return u.origin===root.origin||!!s.origins?.includes(u.origin)
}
export function checkTarget(source,target){
 if(!source.own)external(target)
 if(contradicts(source.channelId,target))throw Error('mismatch')
 if(!permitted(source,target))throw Object.assign(Error('cdn'),{needed:target.origin})
 return target
}
// A channel-specific HTTPS edge may move to a second HTTPS host.
// Never send a plaintext request, relay a query or grant an entire origin.
function stationHop(s,base,next){
 if(!s.edge||!s.channelEdge||base.href!==s.edge||base.protocol!=='https:'||
    !/^\/163189\/[a-z0-9]+\/?$/.test(base.pathname)||!edgeScope(s,base)||
    next.port||next.search||next.hash||s.channelEdge.excluded.includes(next.origin))return
 const path=base.pathname.replace(/\/$/,'')
 if(next.pathname.replace(/\/$/,'')!==path&&!(path==='/163189/hoy2'&&next.pathname==='/163189/hoy'))return
 const secure=new URL(next)
 if(secure.protocol==='http:')secure.protocol='https:'
 if(edgeScope(s,secure))return secure.href
}
// Only a single HLS rendition can replace an edge. No arbitrary URI tags.
export function stationPlaylist(s,base,body){
 if(!s.channelEdge||!body.includes('#EXT-X-STREAM-INF:')||body.includes('URI='))return s
 const refs=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
 if(refs.length!==1)return s
 const target=new URL(refs[0],base)
 if(base.href===s.url&&s.channelEdge.regional&&mirror(base,target,s.channelEdge.id)){
  const edge=edgeScope(s,target)
  if(edge&&scopedPath(target,target))return {...s,edge}
 }
 if(target.protocol!=='https:')return s
 const edge=stationHop(s,base,target)
 return edge?{...s,edge}:s
}
export async function request(value,{signal,headers={},own=false,source}={}){
 if(!own&&source){
  let url=external(value)
  for(let hops=0;hops<=4;hops++){
   checkTarget(source,url)
   const result=await getOnce(url,{signal,headers,follow:true})
   if(!result.location)return {...result,edge:source.edge}
   const next=external(new URL(result.location,url))
   if(hops===1){
    const edge=stationHop(source,url,next)
    if(edge){source={...source,edge};url=new URL(edge);continue}
   }
   if(url.protocol==='https:'&&next.protocol==='http:'){
    if(source.anyEdge&&!next.port&&!source.anyEdge.excluded?.includes('https://'+next.hostname)){
     const upgraded=new URL(next);upgraded.protocol='https:'
     const cid=source.channelId||channel(new URL(source.url).pathname)
     if(!contradicts(cid,upgraded)){url=upgraded;continue}
    }
    throw Error('downgrade')
   }
   const id=source.channelId||channel(new URL(source.url).pathname)
   if(contradicts(id,next))throw Error('mismatch')
   if(!hops&&/\/expired\.html?$/i.test(next.pathname))throw Error('expiredLink')
   if(!hops&&url.href===source.url&&(!permitted(source,next)||source.channelEdge&&next.protocol==='https:')){
    const edge=edgeScope(source,next)
    if(edge)source={...source,edge}
   }
   url=next
  }
  throw Error('redirect')
 }
 return getOnce(value,{signal,headers,own})
}
// Sharing short-lived origin sockets avoids a TCP/TLS handshake per fragment.
const poolOptions={keepAlive:true,keepAliveMsecs:10000,maxSockets:96,maxFreeSockets:24,timeout:20000,noDelay:true}
const agents={'http:':new http.Agent(poolOptions),'https:':new https.Agent(poolOptions)}
const defaultHeaders={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',Accept:'*/*'}
function getOnce(value,{signal,headers,own,follow}){
 if(own)return fetch(value,{signal,headers,redirect:'error'})
 const u=external(value)
 const client=u.protocol==='https:'?https:http
 const reqHeaders={...defaultHeaders,Referer:u.origin+'/',...headers}
 return new Promise((resolve,reject)=>{
  client.get(u,{lookup,signal,headers:reqHeaders,agent:agents[u.protocol],autoSelectFamily:true,autoSelectFamilyAttemptTimeout:500},res=>{
   const status=res.statusCode
   if([301,302,303,307,308].includes(status)&&res.headers.location){
    res.destroy()
    if(!follow)reject(Error('HTTP '+status))
    else resolve({location:res.headers.location})
    return
   }
   if(status<200||status>=300){res.destroy();reject(Error('HTTP '+status));return}
   resolve({url:u.href,ok:true,status,headers:new Headers(res.headers),body:Readable.toWeb(res)})
  }).on('error',reject)
 })
}
export async function readText(res,limit=2097152){
 let total=0
 const chunks=[]
 for await(const chunk of res.body){
  total+=chunk.length
  if(total>limit)throw Error('too_big')
  chunks.push(chunk)
 }
 return Buffer.concat(chunks).toString()
}
