import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {appleLink} from './ios.mjs'

let cache
const read=path=>fs.existsSync(path)?fs.readFileSync(path,'utf8').trim():''
export function webRelease(stamp=read('private/web-version')){
 const match=/^(\d+\.\d+\.\d+) ([a-f0-9]{40})$/.exec(stamp)
 return {version:match?.[1]||'1.4.0-local',revision:match?.[2].slice(0,10)||null}
}
export function releases(){
 const apk='private/mobile/android.apk'
 const stat=fs.statSync(apk,{throwIfNoEntry:false})
 const stamp=stat&&[stat.ino,stat.mtimeMs,stat.ctimeMs,stat.size].join('/')
 if(stat&&stamp!==cache?.stamp){
  cache={stamp,hash:createHash('sha256').update(fs.readFileSync(apk)).digest('hex')}
 }
 const android=stat?cache.hash:null
 const [code,digest]=read('private/mobile/android.build').split(/\s+/)
 const ios=appleLink(read('private/testflight.txt'))
 const iosCode=read('private/mobile/ios.build')
 return {android,androidSize:stat?.size,ios,
  androidBuild:android&&digest===android&&/^\d{1,9}$/.test(code)?Number(code):0,
  iosBuild:ios&&/^\d{1,9}$/.test(iosCode)?Number(iosCode):0}
}
