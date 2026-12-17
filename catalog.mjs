import {catalog} from './auto.mjs'
for(const region of ['cn','hk','mo']){
 try{
  const r=await fetch('https://iptv-org.github.io/iptv/countries/'+region+'.m3u',{redirect:'error',signal:AbortSignal.timeout(10000)})
  for(const {id,url,height,safe} of catalog(await r.text())){
   if(safe)console.log(id,height?height+'p':'未知画质',url.origin+url.pathname.replace(/[^/]+$/,''))
  }
 }catch{console.error(region,'目录获取失败');process.exitCode=1}
}
