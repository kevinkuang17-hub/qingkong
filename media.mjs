// Validate a bounded HLS sample without retaining payloads or signed URLs.
// Keep the verified media playlist in memory only, off public status JSON.
export const startup=Symbol('verified startup playlist')
export function mediaKind(bytes,body,type=''){
 const prefix=bytes.subarray(0,256).toString('utf8').trimStart()
 if(/not available in your (area|region|country)|地区限制|区域限制/i.test(prefix))throw Error('region')
 if(bytes.length<188||/text\/html|application\/(?:problem\+)?json/i.test(type)||/^(?:<|#EXTM3U|\{"|\[\{)/.test(prefix))throw Error('segment')
 const keys=[...body.matchAll(/^#EXT-X-KEY:([^\r\n]+)/gm)]
 if(keys.at(-1)?.[1].includes('METHOD=AES-128'))return 'AES-128'
 if(bytes[0]===71&&bytes[188]===71&&bytes[376]===71)return 'TS'
 if(/^(?:styp|moof|ftyp|sidx|emsg|prft|free|mdat)$/.test(bytes.toString('ascii',4,8)))return 'MP4'
 if(prefix.startsWith('ID3')||bytes[0]===255&&(bytes[1]&224)===224)return 'Audio'
 throw Error('segment')
}

// MPEG-TS video PES presentation timestamp in 90 kHz ticks (33 bits).
export function videoPTS(bytes){
 if(!bytes)return
 for(let i=0;i+188<=Math.min(bytes.length,256*1024);i+=188){
  if(bytes[i]!==71||(bytes[i+1]&192)!==64||!(bytes[i+3]&16))continue
  const p=i+4+((bytes[i+3]&32)?1+bytes[i+4]:0)
  if(p+14>i+188||bytes[p]||bytes[p+1]||bytes[p+2]!==1||(bytes[p+3]&240)!==224)continue
  if(!(bytes[p+7]&128)||bytes[p+8]<5||!(bytes[p+9]&bytes[p+11]&bytes[p+13]&1))continue
  return (bytes[p+9]&14)*536870912+bytes[p+10]*4194304+(bytes[p+11]>>1)*32768+bytes[p+12]*128+(bytes[p+13]>>1)
 }
}
export function synchronized(a,b){
 const left=videoPTS(a),right=videoPTS(b)
 const gap=Math.abs(left-right)
 return Math.min(gap,2**33-gap)<=13500
}
