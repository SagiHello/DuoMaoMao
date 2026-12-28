import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
await build({entryPoints:['public/main.mjs'],bundle:true,minify:true,format:'iife',target:'es2020',outfile:'public/play.js',legalComments:'eof'})
const template=await readFile('public/index.html','utf8')
await writeFile('index.html',template.replace('<head>','<head>\n  <base href="./public/">'))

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
