import http from 'node:http'
import {execFile} from 'node:child_process'
const limit=10*1024*1024
function run(tool,args,data){
 return new Promise((resolve,reject)=>{
  const child=execFile(tool,args,{timeout:7000,maxBuffer:limit,encoding:'buffer',killSignal:'SIGKILL'},(err,out)=>err?reject(err):resolve(out))
  child.stdin.on('error',()=>{})
  child.stdin.end(data)
 })
}
const input=['-v','error','-protocol_whitelist','pipe','-f','mpegts']
async function probe(data){
 const out=await run('ffprobe',[...input,'-show_entries','stream=width,height,codec_name,codec_type','-of','json','pipe:0'],data)
 const {streams}=JSON.parse(out)
 const video=streams.find(s=>s.codec_type==='video')
 if(!video?.width||video.height>2160||video.width>4096||!['h264','hevc'].includes(video.codec_name))throw Error()
 return {...video,audio:streams.find(s=>s.codec_type==='audio')?.codec_name}
}
let busy=0
http.createServer(async(q,r)=>{
 if(q.url==='/health')return r.end('ok')
 if(q.method!=='POST'||!/^\/(probe|360|540|720|1080)$/.test(q.url))return r.writeHead(400).end()
 if(busy>=2)return r.writeHead(503).end()
 busy++
 try{
  const chunks=[];let length=0
  for await(const part of q){
   length+=part.length
   if(length>limit)throw Error()
   chunks.push(part)
  }
  const data=Buffer.concat(chunks)
  const video=await probe(data)
  if(q.url==='/probe')return r.end(JSON.stringify(video))
  const h=Number(q.url.slice(1))
  const hevc=video.codec_name==='hevc'
  const audioOnly=!hevc&&video.audio&&video.audio!=='aac'&&h===video.height&&h!==360
  if(h!==360&&(h>video.height||!hevc&&!audioOnly&&h===video.height))throw Error()
  const k=({360:650,540:1300,720:2300,1080:4500})[h]
  const out=await run('ffmpeg',[...input,'-threads','1','-copyts','-i','pipe:0','-map','0:v:0','-map','0:a:0?',
   ...(audioOnly?['-c:v','copy']:['-vf','scale=-2:'+Math.min(h,video.height)+':flags=fast_bilinear','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',
   '-preset',hevc||h===360?'ultrafast':'veryfast','-tune','zerolatency','-crf','23','-maxrate',k+'k','-bufsize',2*k+'k']),
   ...(hevc||video.audio!=='aac'||h===360?['-c:a','aac','-b:a','128k','-ac','2']:['-c:a','copy']),'-mpegts_copyts','1','-avoid_negative_ts','disabled','-f','mpegts','pipe:1'],data)
  if(out.length<564)throw Error()
  r.end(out)
 }catch{r.writeHead(422).end()}finally{busy--}
}).listen(8766)
