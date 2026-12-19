import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {releases} from './releases.mjs'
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
