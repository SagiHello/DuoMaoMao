import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Raycaster,Vector3,Vector2,SRGBColorSpace} from 'three'
import {standing,shapes} from '../public/poses.mjs'
import {miniature,View,free} from '../public/render.mjs'
import {PAINT_LIMIT,BRUSH_MM,encodeStroke,readPaint,validPaint,simplifyPath} from '../public/paint.mjs'
import {paintPoint,PaintSurface,applyPaint} from '../public/paint-surface.mjs'
import {addSample,Studio} from '../public/studio.mjs'

const white='#ffffff',mint='#18c6ad',gold='#ffcd23'
const pixel=(texture,x,y)=>{
  const {data,width}=texture.image,i=4*(width*y+x)
  return '#'+Buffer.from(data.slice(i,i+3)).toString('hex')
}
const atUV=(texture,uv)=>pixel(texture,Math.floor(uv.x*texture.image.width),Math.floor(uv.y*texture.image.height))
const behind=(model,y,x=0)=>{
  model.updateMatrixWorld()
  const hit=new Raycaster(new Vector3(x,y,1),new Vector3(0,0,-1)).intersectObject(model,true)[0]
  assert.ok(hit?.uv)
  return hit.uv
}
const path=(part,...us)=>us.map(u=>({part,u,v:63}))
const ink=encodeStroke(mint,1,path(0,23,56))+'.'+encodeStroke(gold,3,path(12,0,10))

test('miniature head and torso are exactly as wide, as are the four arms and legs',()=>{
  for(const pose of [standing,...shapes]){
    const [head,,body]=pose.parts
    assert.equal(head.r,.019)
    assert.equal(head.r,body.r)
    assert.equal(pose.parts.filter(p=>p.limb).length,8)
    for(const limb of pose.parts.filter(p=>p.limb))assert.equal(limb.r,.009)
  }
})

test('brush codec handles tiny and long strokes, distinct colours and the last tile',()=>{
  assert.ok(validPaint(ink))
  const strokes=[]
  readPaint(ink,(...args)=>strokes.push(args))
  assert.deepEqual(strokes,[[mint,1,path(0,23,56)],[gold,3,path(12,0,10)]])
  for(const invalid of [null,[],{},'.',ink+'.',ink+'..'+ink,ink+'___\n',ink.slice(0,-1),ink+'\n00',ink.repeat(PAINT_LIMIT),encodeStroke(mint,0,path(13,1))]){
    assert.equal(validPaint(invalid),false)
  }
  const straight=path(2,...Array.from({length:102},(_,i)=>(99+i)%127))
  const simple=simplifyPath([...straight,...path(6,15,18,21)])
  assert.ok(simple.length<8)
  assert.deepEqual(simple.slice(-2),path(6,15,21))
  assert.equal(simple[0].u,99)
  assert.equal(simple.at(-3).u,73)
  const curved=[...path(0,0,10),{part:0,u:21,v:45},...path(0,35,43)]
  assert.deepEqual(simplifyPath(curved),curved)
})

test('the atlas wraps outside seams, never paints another part and supports four real brush widths',()=>{
  const atlas=new PaintSurface(),map=atlas.texture
  assert.equal(map.colorSpace,SRGBColorSpace)
  let lastCount=0
  for(const i of BRUSH_MM.keys()){
    atlas.reset(white,encodeStroke(mint,i,path(0,125,3)))
    assert.equal(pixel(map,1,63),mint)
    assert.equal(pixel(map,126,63),mint)
    assert.equal(pixel(map,63,63),white)
    assert.equal(pixel(map,128,63),white)
    const count=atlas.pixels.reduce((n,p)=>n+Number(p!==0xffffffff),0)
    assert.ok(count>lastCount)
    lastCount=count
  }
  atlas.reset(white,encodeStroke(mint,0,[{part:0,u:64,v:0}]))
  assert.equal(pixel(map,30,1),mint,'pole')
  atlas.reset(gold,'')
  assert.equal(pixel(map,63,63),gold)
})

test('every folded pose exposes valid per-segment UVs without triangles crossing a tile border',()=>{
  for(let shape=-1;shape<shapes.length;shape++){
    const model=miniature(shape)
    const parts=new Set()
    for(const m of model.children){
      const uv=m.geometry.attributes.uv,indices=m.geometry.index.array
      const ids=[]
      for(let i=0;i<uv.count;i++){
        const p=paintPoint(new Vector2().fromBufferAttribute(uv,i))
        assert.ok(p.part>=0&&p.part<13&&p.u>=0&&p.u<=127&&p.v>=0&&p.v<=127)
        ids.push(p.part)
        parts.add(p.part)
      }
      for(let i=0;i<indices.length;i+=3){
        assert.equal(ids[indices[i]],ids[indices[i+1]])
        assert.equal(ids[indices[i]],ids[indices[i+2]])
      }
    }
    assert.equal(parts.size,13)
    free(model)
  }
})

test('a ray-painted stripe and head dot keep their real surface attachment after folding and repainting',()=>{
  const model=miniature(-1)
  const pose=standing
  const head=behind(model,pose.parts[0].a[1]),chest=behind(model,.089)
  assert.equal(paintPoint(head).part,0)
  assert.equal(paintPoint(chest).part,2)
  const drawing=encodeStroke(mint,2,[paintPoint(head)])+'.'+encodeStroke(gold,2,[paintPoint(chest)])
  applyPaint(model,white,drawing)
  const map=model.children[0].material.map
  assert.ok(model.children.every(m=>m.material.map===map))
  assert.equal(atUV(map,head),mint)
  assert.equal(atUV(map,chest),gold)
  for(let shape=0;shape<8;shape++){
    const folded=miniature(shape,white,drawing)
    assert.deepEqual(folded.userData.atlas.pixels,model.userData.atlas.pixels)
    assert.notEqual(folded.userData.atlas,model.userData.atlas)
    if(shape===1)assert.equal(atUV(folded.children[0].material.map,behind(folded,shapes[1].parts[0].a[1])),mint)
    free(folded)
  }
  const view={actors:new Map(),scene:new Scene()}
  const player={id:'test',hp:2,shape:-1,role:'hider',color:white,paint:drawing,x:0,y:0,z:0,yaw:0}
  const draw=()=>View.prototype.updateActor.call(view,player,1/60,0,false)
  draw()
  const actor=view.actors.get(player.id)
  const texture=actor.model.children[0].material.map
  const version=texture.version
  draw()
  assert.equal(texture.version,version,'no texture upload on unchanged frames')
  player.paint=encodeStroke(gold,1,[paintPoint(head)])
  draw()
  assert.equal(atUV(texture,head),gold)
  assert.equal(atUV(texture,chest),white)
  let disposed=0
  texture.addEventListener('dispose',()=>disposed++)
  player.paint=undefined
  player.color=gold
  draw()
  assert.equal(disposed,1)
  assert.ok(actor.model.children.every(m=>m.material.map===null&&m.material.color.getHexString()==='ffcd23'))
  free(model)
})

test('scene samples can be reused, fills and multi-part brush gestures undo as one step',()=>{
  let samples=[]
  for(let i=0;i<10;i++)samples=addSample(samples,'#12345'+i)
  assert.equal(samples.length,8)
  samples=addSample(samples,'#123455')
  assert.equal(samples[0],'#123455')
  assert.equal(new Set(samples).size,8)
  const editor=Object.assign(Object.create(Studio.prototype),{history:[{color:white,paint:''}],position:0,color:gold,refresh(full){this.full=full}})
  editor.finish(ink.split('.'))
  assert.equal(editor.draft.paint,ink)
  editor.action('undo')
  assert.equal(editor.draft.paint,'')
  editor.action('redo')
  assert.equal(editor.draft.paint,ink)
  editor.action('fill')
  assert.deepEqual(editor.draft,{color:gold,paint:''})
  editor.action('undo')
  editor.finish([ink.repeat(PAINT_LIMIT)])
  assert.equal(editor.full,true)
  assert.equal(editor.draft.paint,ink,'never truncate a stroke to fit')
  editor.finish([ink.split('.')[0]])
  editor.action('redo')
  assert.equal(editor.draft.paint,ink+'.'+ink.split('.')[0])
})
