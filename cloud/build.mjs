import {build} from 'esbuild'
import {mkdir,readFile,writeFile,copyFile,access} from 'node:fs/promises'
import {createHash} from 'node:crypto'

// Keep the public delivery artifact self-contained. No external fonts, scripts,
// server addresses, device names or source maps are needed at runtime.
const get=path=>readFile('public/'+path,'utf8')
const manifest='.openai/hosting.json'
await mkdir('dist/server',{recursive:true})
await mkdir('dist/.openai',{recursive:true})
await access(manifest)
await copyFile(manifest,'dist/'+manifest)
const game=await build({entryPoints:['public/main.mjs'],bundle:true,minify:true,format:'iife',target:'es2020',legalComments:'eof',write:false,banner:{js:'window.DUO_PUBLIC=true;'}})
const js=game.outputFiles[0].text
const version=createHash('sha256').update(js).digest('hex').slice(0,12)
const coverPath=await access('cloud/web/cover.webp').then(()=>'cloud/web/cover.webp',()=>'public/assets/cover.png')
const art=createHash('sha256').update(await readFile(coverPath)).update(await get('assets/avatar.svg')).digest('hex').slice(0,12)
const html=(await get('index.html')).replace('src="play.js"','src="play.js?v='+version+'"')
  .replaceAll('assets/avatar.svg','assets/avatar.svg?v='+art)
  .replace('assets/cover.png','assets/cover.png?v='+art)
  .replace('</head>','<style>html #backdrop{background-image:url(assets/cover.png?v='+art+')}</style></head>')
const types={svg:'image/svg+xml',png:'image/png',webp:'image/webp',jpg:'image/jpeg'}
const routes={
  '/':['text/html; charset=utf-8',html],
  '/style.css':['text/css; charset=utf-8',await get('style.css')],
  '/play.js':['text/javascript; charset=utf-8',js],
  '/credits.txt':['text/plain; charset=utf-8',await readFile('docs/credits.txt','utf8')]
}
for (const name of ['cover.png','title.png','home.jpg','garage.jpg','studio.jpg','gallery.jpg','avatar.svg']){
  const key='/assets/'+name
  let file='public'+key
  if(name.endsWith('.png')){
    const compressed='cloud/web/'+name.replace('.png','.webp')
    try{await access(compressed);file=compressed}catch{}
  }
  routes[key]=[types[file.split('.').pop()],await readFile(file,'base64'),true]
}
const code=`
import {endpoint} from './cloud/rooms.mjs'
const files=${JSON.stringify(routes)}
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url)
    if(url.pathname==='/api/room')return endpoint(request,env,ctx)
    if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405})
    const path=url.pathname==='/index.html'?'/':url.pathname
    if(!Object.hasOwn(files,path))return new Response('Not found',{status:404})
    const [type,body,binary]=files[path]
    const bytes=request.method==='HEAD'?null:binary?Uint8Array.from(atob(body),c=>c.charCodeAt(0)):body
    return new Response(bytes,{headers:{
      'Content-Type':type,'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer','Cache-Control':binary?'public, max-age=86400':'no-cache'
    }})
  }
}
`
await build({stdin:{contents:code,resolveDir:process.cwd(),loader:'js'},bundle:true,platform:'browser',format:'esm',minify:true,target:'es2022',outfile:'dist/server/index.js'})
