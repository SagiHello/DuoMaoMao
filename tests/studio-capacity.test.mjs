import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,OrthographicCamera} from 'three'
import {Studio} from '../public/studio.mjs'
import {PaintPreview} from '../public/paint-preview.mjs'
import {PAINT_LIMIT,encodeStroke,readPaint,validPaint} from '../public/paint.mjs'

const base='#fefefe',mint='#18c6ad',gold='#ffcd23'
const point=(u,v=45,part=2)=>({part,u,v})
const ink=(...path)=>encodeStroke(mint,1,path)
const event=(x,y=45,button=0)=>({clientX:x,clientY:y,pointerId:5,button,preventDefault(){}})
const pick=(x,y)=>x<0?null:point(Math.round(x),Math.round(y))

// Pad a different body part so that the requested amount of space remains.
function used(length){
  const dot=ink(point(60,60,12))
  for(let n=1;n<=3;n++){
    const rest=length+1-n*(dot.length+1)
    if(rest%3)continue
    const paint=Array(n).fill(dot).join('.')+dot.slice(-3).repeat(rest/3)
    assert.ok(validPaint(paint))
    assert.equal(paint.length,length)
    return paint
  }
}

// Real preview, atlas, history and pointer handlers. Stub only the DOM, GPU and
// ray intersection so that the sampled coordinates are deterministic.
function studio(t,paint='',hit=pick){
  const elements=new Map(),before=globalThis.document
  function element(id){
    if(!elements.has(id)){
      const classes=new Set()
      elements.set(id,{
        style:{setProperty(){}},focus(){},setPointerCapture(){},
        classList:{remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c),contains:c=>classes.has(c)},
        querySelector:q=>element(id+q),querySelectorAll:()=>[],
        getBoundingClientRect:()=>({left:0,top:0,width:500,height:500})
      })
    }
    return elements.get(id)
  }
  globalThis.document={getElementById:element}
  const uploads=[],editor=Object.assign(Object.create(Studio.prototype),{
    samples:[],size:1,color:mint,panel:element('paintPanel'),card:element('studioCard'),
    match:{cancelTool:()=>editor.close(),send:msg=>uploads.push(msg)}
  })
  const preview=editor.preview=Object.assign(Object.create(PaintPreview.prototype),{
    pivot:new Group(),canvas:element('paintCanvas'),cursor:element('inkCursor'),scale:.001,
    camera:new OrthographicCamera(),pick:hit,
    finish:(...args)=>editor.finish(...args),meter:(...args)=>editor.meter(...args)
  })
  t.after(()=>{
    if(editor.active)editor.close()
    if(before===undefined)delete globalThis.document
    else globalThis.document=before
  })
  editor.open({shape:0,color:base,paint})
  const draw=(from,to=from)=>{
    preview.begin(from)
    preview.move(to)
    const seen=preview.atlas.pixels.slice()
    preview.end(to)
    assert.ok(preview.matches(seen),'releasing keeps exactly the visible texels')
  }
  return {editor,preview,draw,uploads,status:element('inkStatus'),meter:element('inkMeter'),tip:element('studioTip')}
}

test('erasing a blank figure, painting its base colour and filling without changes leave no history or upload',t=>{
  const {editor,preview,draw,uploads,tip,status}=studio(t)
  const version=preview.atlas.texture.version
  editor.action('erase')
  assert.match(tip.textContent,/无需擦除/)
  draw(event(12),event(55))
  editor.choose(base.toUpperCase())
  draw(event(55))
  assert.equal(preview.atlas.texture.version,version)
  editor.action('fill')
  assert.equal(editor.history.length,1)
  assert.equal(status.textContent,'涂装用量 0%')
  editor.action('apply')
  assert.equal(editor.active,false)
  assert.deepEqual(uploads,[])
})

test('same-colour strokes, empty erases on a painted figure and a no-op after undo preserve redo',t=>{
  const start=ink(point(15),point(32))
  const {editor,draw,uploads}=studio(t,start)
  draw(event(15),event(32))
  editor.action('erase')
  draw(event(75),event(88))
  assert.equal(editor.history.length,1)
  editor.choose(gold)
  draw(event(80))
  editor.action('undo')
  editor.action('erase')
  draw(event(80))
  editor.action('redo')
  assert.equal(editor.position,1)
  editor.action('undo')
  assert.equal(editor.draft.paint,start)
  editor.action('apply')
  assert.deepEqual(uploads,[])
})

test('restoring the initial appearance with a different sequence of strokes also skips the upload',t=>{
  const start=ink(point(22))
  const {editor,draw,uploads}=studio(t,start)
  editor.choose(gold)
  draw(event(22))
  editor.choose(mint)
  draw(event(22))
  assert.notEqual(editor.draft.paint,start)
  editor.action('apply')
  assert.deepEqual(uploads,[])
})

test('the shortest visible mark uses at least 1%, erasing it restores 0% without an upload',t=>{
  const {editor,draw,uploads,status}=studio(t)
  draw(event(20))
  assert.equal(editor.draft.paint.length,10)
  assert.match(status.textContent,/ 1%/)
  editor.action('erase')
  draw(event(20))
  assert.match(status.textContent,/ 0%/)
  editor.action('apply')
  assert.deepEqual(uploads,[])
})

test('a partial erasure consumes space, the final erasure frees it and both are reversible',t=>{
  const start=ink(point(15))+'.'+ink(point(65))
  const {editor,draw,uploads,tip}=studio(t,start)
  editor.action('erase')
  assert.match(tip.textContent,/底色.*占用/)
  draw(event(15))
  const partial=start+'.'+encodeStroke(base,1,[point(15)])
  assert.equal(editor.draft.paint,partial)
  draw(event(65))
  assert.equal(editor.draft.paint,'')
  editor.action('undo')
  assert.equal(editor.draft.paint,partial)
  editor.action('undo')
  assert.equal(editor.draft.paint,start)
  editor.action('redo')
  editor.action('redo')
  editor.action('apply')
  assert.deepEqual(uploads,[{type:'skin',color:base,paint:''}])
})

for(const length of [2690,2699,2700])test('no room at '+length+' characters blocks preview immediately but preserves rotation and fill',t=>{
  const {editor,preview,draw,uploads,status,meter}=studio(t,used(length))
  const version=preview.atlas.texture.version
  draw(event(10),event(70))
  assert.equal(preview.canvas.style.cursor,'not-allowed')
  assert.equal(preview.cursor.hidden,true)
  assert.equal(preview.atlas.texture.version,version)
  assert.equal(editor.position,0)
  assert.match(status.textContent,/已满/)
  assert.doesNotMatch(status.textContent,/撤销/)
  assert.equal(meter.classList.contains('full'),true)
  assert.equal(meter.querySelector('i').style.width,'100%')
  preview.move(event(-10))
  assert.equal(preview.canvas.style.cursor,'grab')
  assert.equal(preview.cursor.hidden,true)
  for(const from of [event(-10),event(34,45,2),event(23)]){
    if(from.clientX===23)editor.action('turn')
    const angle=preview.pivot.rotation.y
    draw(from,event(60))
    assert.notEqual(preview.pivot.rotation.y,angle)
  }
  editor.action('pose')
  assert.equal(editor.standing,true)
  editor.action('fill')
  assert.equal(editor.draft.paint,'')
  assert.equal(meter.classList.contains('full'),false)
  editor.action('undo')
  assert.equal(editor.draft.paint.length,length)
  editor.action('apply')
  assert.deepEqual(uploads,[])
})

test('exactly 11 free characters displays 99%, permits one point and keeps it when dragging beyond capacity',t=>{
  const start=used(2689)
  const {editor,preview,draw,uploads,status,meter}=studio(t,start)
  assert.match(status.textContent,/99%/)
  assert.equal(meter.classList.contains('full'),false)
  const sample=event(15)
  preview.begin(sample)
  const dot=preview.atlas.pixels.slice()
  assert.ok(!preview.matches(editor.original))
  preview.move(event(75))
  assert.ok(preview.matches(dot))
  assert.match(status.textContent,/已满/)
  preview.end(event(75))
  assert.ok(preview.matches(dot))
  const paint=start+'.'+ink(point(15))
  assert.equal(paint.length,PAINT_LIMIT)
  assert.equal(editor.draft.paint,paint)
  assert.match(status.textContent,/撤销/)
  draw(event(62))
  assert.equal(editor.position,1)
  editor.action('undo')
  assert.match(status.textContent,/99%/)
  editor.action('redo')
  editor.action('apply')
  assert.deepEqual(uploads,[{type:'skin',color:base,paint}])
})

test('the last two points can stretch into a long straight line and stop at a bend',t=>{
  const start=used(2686)
  const {editor,preview,status}=studio(t,start)
  preview.begin(event(10))
  preview.move(event(60))
  const line=preview.atlas.pixels.slice()
  preview.move(event(60,110))
  assert.ok(preview.matches(line))
  assert.match(status.textContent,/已满/)
  preview.end(event(60,110))
  assert.ok(preview.matches(line))
  assert.equal(editor.draft.paint,start+'.'+ink(point(10),point(60)))
  assert.equal(editor.position,1)
})

test('crossing gaps reserves the next separator and header, all visible marks undo together',t=>{
  const start=used(2678)
  const {editor,preview}=studio(t,start,x=>x%2?point(x*12):null)
  preview.begin(event(1))
  for(let x=2;x<=5;x++)preview.move(event(x))
  const seen=preview.atlas.pixels.slice()
  preview.end(event(5))
  assert.ok(preview.matches(seen))
  assert.equal(editor.draft.paint,start+'.'+ink(point(12))+'.'+ink(point(36)))
  editor.action('undo')
  assert.equal(editor.draft.paint,start)
})

test('long gestures keep a bounded tail, discard all checkpoints on cancel and commit the accepted prefix on release',t=>{
  let samples=0
  const {editor,preview,status}=studio(t,'',()=>point(15,45,(samples++)%2))
  const gesture=()=>{
    preview.begin(event(0))
    for(let i=1;i<=6;i++){
      preview.move(event(i*400))
      assert.ok(preview.drag.tail.length<=64)
    }
    assert.equal(preview.drag.full,true)
    assert.match(status.textContent,/已满/)
  }
  const before=preview.atlas.pixels.slice()
  gesture()
  preview.cancel()
  assert.ok(preview.matches(before))
  assert.equal(editor.position,0)
  assert.match(status.textContent,/ 0%/)
  gesture()
  const seen=preview.atlas.pixels.slice()
  preview.end(event(2400))
  assert.ok(preview.matches(seen))
  assert.equal(editor.position,1)
  assert.ok(validPaint(editor.draft.paint))
  assert.equal(editor.draft.paint.length,2698)
  readPaint(editor.draft.paint,(_color,_size,path)=>assert.equal(path.length,897))
})

test('over 4096 compressible pointer samples remain drawable without reprocessing the entire gesture',t=>{
  let samples=0
  const {editor,preview}=studio(t,'',()=>point(samples++%127))
  preview.begin(event(0))
  for(let i=1;i<=20;i++){
    preview.move(event(i*400))
    assert.ok(preview.drag.tail.length<=64)
  }
  assert.ok(samples>4096)
  assert.ok(!preview.drag.full)
  const seen=preview.atlas.pixels.slice()
  preview.end(event(8000))
  assert.ok(preview.matches(seen))
  assert.ok(editor.draft.paint.length>0&&validPaint(editor.draft.paint))
})
