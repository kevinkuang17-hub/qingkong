import fs from 'node:fs'
import {local,parse} from './sources.mjs'
try{
 const [file,until]=process.argv.slice(2)
 const {out,skipped}=parse(fs.readFileSync(file,'utf8'),until,undefined,true)
 const merged={...local(),...out}
 console.log('匹配频道',Object.keys(out).join(' '),'忽略',skipped.length)
 if(process.argv.includes('--apply')&&Object.keys(out).length){
  const tmp='sources.json.'+Date.now()
  fs.writeFileSync(tmp,JSON.stringify(merged,null,2),{flag:'wx',mode:0o600})
  if(fs.existsSync('sources.json'))fs.copyFileSync('sources.json',tmp+'.bak')
  fs.renameSync(tmp,'sources.json')
  console.log('已合并，监测服务将自动加载。')
 }else console.log('仅预览，未写入。')
}catch{console.error('导入失败，请检查格式、频道名、HTTP(S) 地址及有效期。');process.exitCode=1}
