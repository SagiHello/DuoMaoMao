import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
await build({entryPoints:['public/main.mjs'],bundle:true,minify:true,format:'iife',target:'es2020',outfile:'public/play.js',legalComments:'eof'})
const template=await readFile('public/index.html','utf8')
// The project root serves GitHub Pages and opens directly from disk. Prefer
// the smaller menu artwork on Pages, with local PNGs as a fallback.
const version=async file=>createHash('sha256').update(await readFile('public/'+file)).digest('hex').slice(0,12)
const script='play.js?v='+await version('play.js')
const stylesheet='style.css?v='+await version('style.css')
const cover='../cloud/web/cover.webp?v='+await version('../cloud/web/cover.webp')
const avatar='assets/avatar.svg?v='+await version('assets/avatar.svg')
const entry=template.replace('<head>','<head>\n  <base href="./public/">')
  .replaceAll('assets/avatar.svg',avatar)
  .replace('<link rel="preload" href="assets/cover.png" as="image">',`<link rel="preload" href="${script}" as="script">
  <link rel="preload" href="${cover}" as="image" onerror="document.documentElement.classList.add('cover-fallback')">
  <style>html:not(.cover-fallback) #backdrop{background-image:url(${cover})}</style>`)
  .replace('src="assets/title.png"',`src="../cloud/web/title.webp" onerror="this.onerror=null;this.src='assets/title.png'"`)
  .replace('href="style.css"',`href="${stylesheet}" onerror="this.onerror=null;this.href='${stylesheet}&amp;retry=1'"`)
  .replace('<script src="play.js"></script>',`<script>
    function retryGame(){
      const notice=document.getElementById('notice')
      notice.textContent='正在重新加载游戏…'
      notice.hidden=false
      const retry=document.createElement('script')
      retry.onload=()=>{notice.hidden=true}
      retry.onerror=()=>{
        const button=document.createElement('button')
        button.textContent='游戏加载失败，点击重试'
        button.style.pointerEvents='auto'
        button.style.color='inherit'
        button.onclick=()=>location.reload()
        notice.replaceChildren(button)
        button.focus()
      }
      retry.src='${script}&retry=1'
      document.body.appendChild(retry)
    }
  </script>
  <script src="${script}" onerror="retryGame()"></script>`)
await writeFile('index.html',entry)

if(process.argv.includes('--portable')){
  const {mkdir}=await import('node:fs/promises')
  const css=await readFile('public/style.css','utf8')
  const js=await readFile('public/play.js','utf8')
  let html=template.replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+css+'</style>')
    .replace('<script src="play.js"></script>',()=>'<script>'+js.replaceAll('</script','<\\/script')+'</script>')
    .replace('<link rel="preload" href="assets/cover.png" as="image">','')
  for(const file of ['cover.png','title.png','avatar.svg','home.jpg','garage.jpg','gallery.jpg','studio.jpg']){
    const ext=file.split('.').at(-1)
    const mime={png:'image/png',svg:'image/svg+xml',jpg:'image/jpeg'}[ext]
    const data=await readFile('public/assets/'+file,'base64')
    if(!html.includes('assets/'+file))throw Error('Missing asset: '+file)
    html=html.replaceAll('assets/'+file,'data:'+mime+';base64,'+data)
  }
  const credits=await readFile('docs/credits.txt','utf8')
  await mkdir('release',{recursive:true})
  await writeFile('release/DuoMaoMao.html',html+'\n<!--\n'+credits.replaceAll('--','–')+'\n-->')
}
