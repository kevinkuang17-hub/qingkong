import test from 'node:test'
import assert from 'node:assert/strict'
import {appleLink,appleProject} from './ios.mjs'
test('Apple package only includes fixed native resources and the configured HTTPS origin',()=>{
 const pkg=appleProject('https://tv.example')
 assert.equal(pkg.readUInt32LE(0),0x04034b50)
 assert.equal(pkg.readUInt16LE(pkg.length-12),7)
 assert.ok(pkg.includes('Qingkong.swiftpm/TV.swift'))
 assert.ok(pkg.includes('https://tv.example'))
 assert.ok(pkg.includes('import AVKit'))
 assert.ok(!pkg.includes('https://localhost'))
 for(const base of ['','http://tv.example','https://tv.example/secret','https://user@tv.example','https://tv.example"'])assert.equal(appleProject(base),null)
})
test('only official invitation and App Store links can replace the native project',()=>{
 for(const link of ['https://testflight.apple.com/join/a12B','https://apps.apple.com/cn/app/id123456789'])assert.equal(appleLink(link),link)
 for(const link of ['https://testflight.apple.com.evil.example/join/a12B','https://apps.apple.com/app/id1234567?redirect=bad','javascript:alert(1)'])assert.equal(appleLink(link),null)
})

test('Apple profile is a removable web shortcut bound to the public HTTPS site',async()=>{
 const {webClip}=await import('./ios.mjs')
 for(const base of ['','http://tv.example','https://tv.example/x','https://user@tv.example','https://tv.example?a=b'])assert.equal(webClip(base),null)
 const xml=webClip('https://tv.example')
 assert.ok(xml.includes('<string>https://tv.example/</string>'))
 assert.equal(xml.match(/<key>PayloadType<\/key>/g).length,2)
 assert.ok(xml.includes('com.apple.webClip.managed'))
 assert.ok(xml.includes('<key>IsRemovable</key><true/>'))
 assert.ok(!xml.includes('ios.ipa'))
})

test('profile publishing fails closed without an active signed bundle',async()=>{
 const {signedProfile}=await import('./ios.mjs')
 assert.equal(signedProfile('https://tv.example','not-present.invalid'),null)
 assert.equal(signedProfile('https://tv.example','mobile/ios/Assets.xcassets/Contents.json'),null)
})
