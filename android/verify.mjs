import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'

const apk=process.argv[2]
const unzip=(...args)=>execFileSync('unzip',args,{encoding:'utf8',maxBuffer:4096*1024})
const entries=unzip('-Z1',apk).trim().split('\n')
const expected=['index.html','style.css','play.js','assets/avatar.svg','assets/cover.webp',
                'assets/title.webp','assets/home.jpg','assets/garage.jpg','assets/gallery.jpg','assets/studio.jpg']
const contents=entries.filter(f=>f.startsWith('assets/')).sort()
assert.deepEqual(contents,['assets/credits.txt',...expected.map(f=>'assets/game/'+f)].sort())
for(const f of ['classes.dex','AndroidManifest.xml','resources.arsc'])assert.ok(entries.includes(f),f)
assert.ok(!entries.some(f=>/\.p12$|\.pass$|\.jks$|keystore|\.env$|\.git\//i.test(f)))
const java=readFileSync('android/src/io/github/sagihello/duomaomao/GameActivity.java','utf8')
for(const f of expected)assert.ok(java.includes('case "'+f+'"'),f)
const read=f=>unzip('-p',apk,'assets/game/'+f)
const html=read('index.html'),css=read('style.css'),js=read('play.js')
assert.ok(html.includes('src="play.js"'))
assert.ok(css.includes('assets/cover.webp')&&html.includes('assets/title.webp'))
assert.ok(!html.includes('assets/cover.png')&&!css.includes('assets/cover.png'))
assert.ok(!html.includes('<base'))
assert.ok(js.includes('duoBack'))
for(const id of ['chatButton','chatPanel','chatInput','chatSend','chatTabs','spectate','placeConfirm','scope','paintPanel']){
  assert.ok(html.includes('id="'+id+'"')&&js.includes(id),id)
}
assert.ok(js.includes('chatAfter')&&js.includes('spectateCount'))
for(const id of ['paintCanvas','inkRecent','paintAck','paintRev','inkSamples','ranges','hits'])assert.ok(js.includes(id),id)
for(const [file,source] of [['avatar.svg','public/assets'],['cover.webp','cloud/web']]){
  assert.deepEqual(execFileSync('unzip',['-p',apk,'assets/game/assets/'+file]),readFileSync(source+'/'+file))
}
for(const url of ['https://sagihello.github.io','https://duomaomao-3d.rosyflour256.chatgpt.site/api/room']){
  assert.ok(java.includes(url)&&js.includes(url),url)
}
for(const f of expected.filter(f=>f.endsWith('.jpg')))assert.ok(js.includes(f),f)
new Script(js)
console.log('APK contents, browser entry, scene previews, native routes and room endpoint verified.')
