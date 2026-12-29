import test from 'node:test'
import assert from 'node:assert/strict'
import {coverage} from '../public/camouflage.mjs'
import {encodeStroke,validPaint,PAINT_LIMIT} from '../public/paint.mjs'
import {standing} from '../public/poses.mjs'
import {PaintSurface} from '../public/paint-surface.mjs'

const white='#ffffff',red='#dc1234',green='#12ca90',blue='#1234bb'
const rgb=hex=>parseInt(hex.slice(1),16)
const point=(part,u,v)=>({part,u,v})
const dot=(hex,size=0,part=0,u=63,v=63)=>encodeStroke(hex,size,[point(part,u,v)])
const amount=(mix,color)=>mix.find(c=>c.rgb===rgb(color))?.weight??0
function check(mix){
  assert.equal(new Set(mix.map(c=>c.rgb)).size,mix.length)
  assert.ok(mix.every(c=>Number.isInteger(c.rgb)&&c.rgb>=0&&c.rgb<=0xffffff&&c.weight>0&&c.weight<=1))
  assert.equal(mix.reduce((n,c)=>n+c.weight,0),1)
}
const flood=(color,parts)=>encodeStroke(color,3,parts.flatMap(part=>
  Array.from({length:8},(_,i)=>[0,42,84,127].map(u=>point(part,u,i*18))).flat()))

test('camouflage: empty or invalid drawings leave only the base, and repeating a mark never adds area',()=>{
  for(const invalid of [undefined,null,'',{},'oops',dot(red)+'.',dot(red).repeat(PAINT_LIMIT)]){
    assert.deepEqual(coverage(white,invalid),[{rgb:0xffffff,weight:1}])
  }
  const mark=dot(red)
  const once=coverage(white,mark)
  check(once)
  assert.ok(amount(once,red)>0&&amount(once,red)<.001)
  assert.deepEqual(coverage(white,Array(100).fill(mark).join('.')),once)
  assert.deepEqual(coverage(white,mark+'.'+dot(green)),coverage(white,dot(green)))
  assert.deepEqual(coverage(white,mark+'.'+dot(white)),coverage(white,''))
})

test('camouflage: all four brush widths, partial overwrites, mixed-case RGB and erasing to the base',()=>{
  let previous=0
  for(let size=0;size<4;size++){
    const color=amount(coverage(white,dot(red,size)),red)
    assert.ok(color>previous)
    previous=color
  }
  const large=dot(red,3),small=dot(green,1)
  const mix=coverage(blue,large+'.'+small)
  check(mix)
  assert.equal(mix.length,3)
  assert.ok(Math.abs(amount(mix,red)+amount(mix,green)-previous)<1e-12)
  assert.deepEqual(coverage(blue,small+'.'+large),coverage(blue,large))
  assert.deepEqual(coverage(blue,large+'.'+dot(red.toUpperCase(),1)),coverage(blue,large))
  const erased=coverage(blue,[large,small,dot(blue,1)].join('.'))
  assert.equal(amount(erased,green),0)
  assert.ok(Math.abs(amount(erased,red)-amount(mix,red))<1e-12)
  assert.ok(amount(erased,blue)>amount(mix,blue))
})

test('camouflage: follow the short seam and never connect unrelated body tiles',()=>{
  const stroke=(...pts)=>encodeStroke(green,1,pts)
  const at=(u,part=0)=>point(part,u,64)
  assert.deepEqual(coverage(blue,stroke(at(0))),coverage(blue,stroke(at(127))))
  const across=coverage(blue,stroke(at(125),at(2)))
  const near=coverage(blue,stroke(at(60),at(64)))
  assert.ok(Math.abs(amount(across,green)-amount(near,green))<.0001)
  assert.ok(amount(across,green)<.002)
  assert.deepEqual(coverage(white,stroke(at(0),at(90,12))),
    coverage(white,stroke(at(0))+'.'+stroke(at(90,12))))
})

test('camouflage: fully painted segments contribute their physical areas, without atlas padding or duplicate joint caps',()=>{
  const all=standing.parts.map((_,i)=>i)
  const total=standing.parts.map(({a,b,r,limb})=>{
    const length=Math.hypot(...a.map((x,i)=>x-b[i]))
    return 2*Math.PI*r*(length+(limb?1:2)*r)
  })
  for(const part of [0,2,6,12]){
    const mix=coverage(blue,flood(green,[part]))
    const expected=total[part]/total.reduce((a,b)=>a+b)
    assert.ok(Math.abs(amount(mix,green)-expected)<.0001)
  }
  const paint=flood(blue,all)
  assert.ok(validPaint(paint))
  assert.deepEqual(coverage(white,paint),[{rgb:rgb(blue),weight:1}])
  const split=coverage(white,flood(red,all.slice(0,5))+'.'+flood(green,all.slice(5)))
  assert.equal(amount(split,white),0)
  check(split)
})

// Read the browser's final pixels, using an independent integral of the
// capsule surface area between successive latitudes as reference.
function reference(base,paint){
  const atlas=new PaintSurface()
  atlas.reset(base,paint)
  const {data,width}=atlas.texture.image
  const areas=new Map()
  let total=0
  for(const [i,{a,b,r,limb}] of standing.parts.entries()){
    const length=Math.hypot(...a.map((x,j)=>x-b[j]))
    const cap=Math.PI*r/2,arc=2*cap+length
    const area=h=>h<cap?r*(1-Math.cos(h/r)):h>cap+length?r+length+r*Math.cos((arc-h)/r):r+h-cap
    for(let row=0;row<124;row++){
      const lo=Math.max(limb?cap:0,row*arc/124),hi=(row+1)*arc/124
      if(lo>=hi)continue
      const weight=(area(hi)-area(lo))*r
      for(let x=0;x<124;x++){
        const k=4*(((i>>2)*128+2+row)*width+(i%4)*128+2+x)
        const color=(data[k]<<16)|(data[k+1]<<8)|data[k+2]
        areas.set(color,(areas.get(color)??0)+weight)
        total+=weight
      }
    }
  }
  atlas.texture.dispose()
  return new Map(Array.from(areas,([color,a])=>[color,a/total]))
}

test('camouflage: mixed diagonal and wrapped strokes track the actual browser texture',()=>{
  const paint=[
    encodeStroke(red,3,[point(0,125,15),point(0,4,90),point(0,42,30),point(0,88,103)]),
    encodeStroke(green,2,[point(2,13,49),point(2,71,66),point(11,93,65),point(11,125,124)]),
    encodeStroke(blue,1,[point(0,67,78),point(0,117,35),point(0,31,42)]),
    encodeStroke(white,0,[point(0,103,61),point(0,22,57)]),dot(red,2,2,30,102)
  ].join('.')
  const mix=coverage(white,paint),expected=reference(white,paint)
  check(mix)
  assert.equal(mix.length,expected.size)
  for(const {rgb,weight} of mix)assert.ok(Math.abs(expected.get(rgb)-weight)<.001)
})

test('camouflage: maximum valid paths, maximum palette and bounded reuse across restored states',()=>{
  const long=encodeStroke(green,0,[point(12,63,83)])+'.'+encodeStroke(red,3,
    Array.from({length:894},(_,i)=>point(0,(53*i)%127,(i%2)*127)))
  assert.equal(long.length,PAINT_LIMIT)
  assert.ok(validPaint(long))
  const mix=coverage(white,long)
  check(mix)
  assert.ok(amount(mix,red)>.12&&amount(mix,red)<.13)
  assert.ok(amount(mix,green)>0)
  assert.strictEqual(coverage(white,JSON.parse(JSON.stringify(long))),mix)
  assert.throws(()=>{mix[0].weight=0})
  const palette=Array.from({length:245},(_,i)=>dot('#'+i.toString(16).padStart(6,'0'),
    0,0,(i%20)*6,18+Math.floor(i/20)*7)).join('.')
  assert.ok(validPaint(palette))
  const colors=coverage(white,palette)
  check(colors)
  assert.equal(colors.length,246)
  for(let i=0;i<64;i++)coverage(white,dot(green,1,0,i,63))
  const restored=coverage(white,long)
  assert.notStrictEqual(restored,mix)
  assert.deepEqual(restored,mix)
})
