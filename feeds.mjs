import fs from 'node:fs'
import {ids} from './directory.mjs'
const format=/^\/feeds\/([a-z0-9]+)\/([a-zA-Z0-9_-]+\.(m3u8|ts|m4s|mp4))$/
const regular=path=>fs.lstatSync(path,{throwIfNoEntry:false})
export function feedPath(path){
 const match=format.exec(path)
 if(!match||!ids.includes(match[1]))return
 try{
  if(!regular('feeds')?.isDirectory()||!regular('feeds/'+match[1])?.isDirectory())return
  if(regular(path.slice(1))?.isFile())return path.slice(1)
 }catch{}
}
export function feeds(origin){
 const found={}
 for(const id of ids){
  const path='/feeds/'+id+'/index.m3u8'
  const file=feedPath(path)
  const time=file&&regular(file)?.mtimeMs
  if(time&&time+90000>Date.now()){
   found[id]={url:origin+path,until:new Date(time+90000).toISOString(),own:true}
  }
 }
 return found
}
