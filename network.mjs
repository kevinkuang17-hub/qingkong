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
export function permitted(s,u){
 if(u.username||u.password)return false
 const root=new URL(s.url)
 if(s.own)return u.origin===root.origin&&u.pathname.startsWith(new URL('.',root).pathname)
 return u.origin===root.origin||!!s.origins?.includes(u.origin)
}
export async function request(value,{signal,headers={},own=false}={}){
 if(own)return fetch(value,{signal,headers,redirect:'error'})
 const u=external(value)
 const client=u.protocol==='https:'?https:http
 return new Promise((resolve,reject)=>{
  client.get(u,{lookup,signal,headers,agent:false,family:4},res=>{
   const status=res.statusCode
   if(status<200||status>=300){res.destroy();reject(Error('HTTP '+status));return}
   resolve({ok:true,status,headers:new Headers(res.headers),body:Readable.toWeb(res)})
  }).on('error',reject)
 })
}
export async function readText(res){
 let total=0
 const chunks=[]
 for await(const chunk of res.body){
  total+=chunk.length
  if(total>2097152)throw Error('too_big')
  chunks.push(chunk)
 }
 return Buffer.concat(chunks).toString()
}
