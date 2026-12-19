import {createHash} from "node:crypto"
import fs from 'node:fs'
import {crc32} from 'node:zlib'

// A deterministic ZIP of the fixed public Swift Playgrounds file set only.
export function appleProject(base){
 if(!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base))return null
 const assets='Assets.xcassets/',icons=assets+'AppIcon.appiconset/'
 const files=['Package.swift','TV.swift',assets+'Contents.json',icons+'Contents.json',icons+'Icon.png',assets+'Brand.imageset/Contents.json',assets+'Brand.imageset/Brand.png']
 const records=[],directory=[]
 let offset=0
 for(const name of files){
  const path=Buffer.from('Qingkong.swiftpm/'+name)
  let data=fs.readFileSync('mobile/ios/'+name)
  if(name==='TV.swift')data=Buffer.from(data.toString().replace('"https://localhost"',JSON.stringify(base)))
  const header=Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(20,4)
  header.writeUInt16LE(33,12)
  header.writeUInt32LE(crc32(data),14)
  header.writeUInt32LE(data.length,18)
  header.writeUInt32LE(data.length,22)
  header.writeUInt16LE(path.length,26)
  const item=Buffer.alloc(46)
  item.writeUInt32LE(0x02014b50)
  item.writeUInt16LE(20,4)
  header.copy(item,6,4)
  item.writeUInt32LE(offset,42)
  directory.push(item,path)
  records.push(header,path,data)
  offset+=header.length+path.length+data.length
 }
 const end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50)
 end.writeUInt16LE(files.length,8)
 end.writeUInt16LE(files.length,10)
 const index=Buffer.concat(directory)
 end.writeUInt32LE(index.length,12)
 end.writeUInt32LE(offset,16)
 return Buffer.concat([...records,index,end])
}
export function appleLink(value){
 if(/^https:\/\/testflight\.apple\.com\/join\/[a-zA-Z0-9]+$/.test(value))return value
 if(/^https:\/\/apps\.apple\.com\/(?:[a-z]{2}\/)?app\/(?:[\w%.-]+\/)?id\d{6,15}$/.test(value))return value
 return null
}

// A removable Web Clip only. Use the configured public origin, never Host.
export function webClip(base){
 if(!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base))return null
 let site
 try{site=new URL(base)}catch{return null}
 if(!site.hostname.includes('.')||site.origin!==base)return null
 const icon=fs.readFileSync('public/touch.png').toString('base64')
 const identifier=site.hostname.split('.').reverse().join('.')+'.qingkong.webclip'
 return fs.readFileSync(new URL('./webclip.plist',import.meta.url),'utf8')
  .replaceAll('@@SPACE@@',' ').replaceAll('@@BASE@@',base).replaceAll('@@IDENTIFIER@@',identifier).replace('@@ICON@@',icon)
}

// Only the host signing job writes this atomic, verified CMS bundle.
// Never mount signing keys or the ACME store into the playback service.
export function signedProfile(base,path='private/mobile/profile.json'){
 try{
  const xml=webClip(base)
  if(!xml||fs.statSync(path).size>1048576)return null
  const {cms,expires,digest}=JSON.parse(fs.readFileSync(path,'utf8'))
  const bytes=Buffer.from(cms,'base64')
  if(!(Date.parse(expires)>Date.now())||bytes[0]!==0x30||!bytes.includes(Buffer.from(xml)))return null
  if(createHash('sha256').update(bytes).digest('hex')!==digest)return null
  return bytes
 }catch{return null}
}
