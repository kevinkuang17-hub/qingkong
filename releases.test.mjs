import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {webRelease,releases} from './releases.mjs'
test('announce only a matching published APK and a configured Apple release',t=>{
 const old=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'qk-release-'))
 t.after(()=>{process.chdir(old);fs.rmSync(tmp,{recursive:true})})
 process.chdir(tmp);fs.mkdirSync('private/mobile',{recursive:true})
 fs.writeFileSync('private/mobile/ios.build','4')
 fs.writeFileSync('private/mobile/android.apk','example')
 assert.equal(releases().androidBuild,0)
 assert.equal(releases().iosBuild,0)
 fs.writeFileSync('private/mobile/android.build','4 '+releases().android+'\n')
 fs.writeFileSync('private/testflight.txt','https://testflight.apple.com/join/example')
 assert.equal(releases().iosBuild,4)
 assert.equal(releases().androidBuild,4)
 fs.writeFileSync('private/mobile/android.apk','another example')
 assert.equal(releases().androidBuild,0)
})

test('web version follows commits across nested deployments, never restart count',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'qk-version-'))
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
 const src=path.join(temp,'repo')
 const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8'}).trim()
 fs.mkdirSync(src)
 git('init','-q')
 const commit=()=>git('-c','user.name=Test','-c','user.email=test@example.org','commit','--allow-empty','-qm','release')
 const script=path.join(temp,'stamp-version.sh')
 fs.copyFileSync(new URL('./stamp-version.sh',import.meta.url),script)
 const stamp=()=>{
  execFileSync('sh',[script],{env:{...process.env,QK_RELEASE_SOURCE:src}})
  return webRelease(fs.readFileSync(path.join(temp,'private/web-version'),'utf8').trim())
 }
 commit()
 const first=stamp()
 assert.deepEqual(first,{version:'1.4.1',revision:git('rev-parse','HEAD').slice(0,10)})
 assert.deepEqual(stamp(),first)
 commit()
 assert.equal(stamp().version,'1.4.2')
 assert.equal(webRelease('invalid').revision,null)
})
