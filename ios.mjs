import fs from 'node:fs'
import {crc32} from 'node:zlib'

// A deterministic ZIP of the fixed public Swift Playgrounds file set only.
export function appleProject(base){
 if(!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base))return null
 const assets='Assets.xcassets/',icons=assets+'AppIcon.appiconset/'
 const files=['Package.swift','TV.swift',assets+'Contents.json',icons+'Contents.json',icons+'Icon.png']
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
