import {build} from 'esbuild'
import {mkdir, copyFile, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

// Stage only the runtime resources. No source tree, host configuration, game
// sessions or signing information should ever travel in the installed APK.
const out=process.argv[2]
if (!out) throw new Error('Pass the APK assets output directory')
const game=join(out,'game')
const images=join(game,'assets')
await mkdir(images,{recursive:true})
for (const name of ['avatar.svg','garage.jpg','gallery.jpg','studio.jpg','home.jpg']) {
  await copyFile('public/assets/'+name,join(images,name))
}
for (const name of ['cover.webp','title.webp']) {
  await copyFile('cloud/web/'+name,join(images,name))
}
await copyFile('docs/credits.txt',join(out,'credits.txt'))
const template=await readFile('public/index.html','utf8')
const html=template
  .replace('assets/cover.png','assets/cover.webp')
  .replace('assets/title.png','assets/title.webp')
  .replace('<script src="play.js"></script>',`<div id="startup" role="status">
    <strong>正在打开躲猫猫…</strong>
    <span>如果游戏没有启动，请更新 Android System WebView 或 Chrome，然后重新打开。</span>
  </div>
  <script src="play.js"></script>`)
const css=(await readFile('public/style.css','utf8'))
  .replace('assets/cover.png','assets/cover.webp')
  .replace('max-height:94dvh','max-height:94vh;max-height:94dvh')
await writeFile(join(game,'index.html'),html)
await writeFile(join(game,'style.css'),css+`
/* The Android activity handles immersive mode itself. */
[data-action="full"]{display:none!important}
#startup{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1472e8;color:white;text-align:center;gap:1rem;padding:2rem;font-size:16px}
#startup strong{font-size:22px}
#startup span{max-width:24em;animation:help 3s step-end}
@keyframes help{from{opacity:0}to{opacity:1}}
@media(pointer:coarse){.textInput{font-size:max(16px,1.16em)}}
`)
await build({
  stdin:{
    contents:`import './android/runtime.mjs'
      import './public/main.mjs'
      document.getElementById('startup').remove()`,
    resolveDir:process.cwd()
  },
  outfile:join(game,'play.js'),
  bundle:true, minify:true, format:'iife', target:'chrome79', legalComments:'eof'
})
