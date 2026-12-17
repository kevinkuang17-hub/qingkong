import {discover,candidates,stats} from './auto.mjs'
import {readText} from './network.mjs'
await discover(async(url,signal,limit)=>{
 const response=await fetch(url,{signal,redirect:'error'})
 if(!response.ok)throw Error('catalog')
 return readText(response,limit)
})
for(const item of candidates()){
 const url=new URL(item.url)
 console.log(item.id,item.height?item.height+'p':'未知画质',url.origin+url.pathname.replace(/[^/]+$/,''))
}
if(stats.directories<stats.total){console.error('部分目录获取失败');process.exitCode=1}
