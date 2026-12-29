import {BRUSH_MM,PAINT_LIMIT,readPaint} from './paint.mjs'
import {parts,edge,span,wrapDelta,brushReach} from './paint-raster.mjs'

// The editor trims the first hemisphere of each limb at its shared joint.
// Elsewhere a texel represents a strip of arc length times its share of
// that latitude's circumference. Neither wrap padding nor unused tiles count.
const surfaces=parts.map(({radii,arc,trim})=>{
  const area=new Float64Array(span)
  let total=0
  for(let i=0;i<span;i++){
    const height=Math.min(arc/span,Math.max(0,(i+1)*arc/span-trim))
    area[i]=height*2*Math.PI*radii[i+edge]/span
    total+=area[i]*span
  }
  return {area,total}
})

// A 2700-character drawing fits at most 245 strokes. Reuse a single 15 KiB
// tile of palette indices, working on one segment of the body at a time.
const pixels=new Uint8Array(span*span)
function line({heights,radii,arc},a,b,r,ink){
  if(a.v>b.v)[a,b]=[b,a]
  const x=a.u*span/127,du=wrapDelta(b.u-a.u)*span/127
  const y=a.v*arc/127,dy=(b.v-a.v)*arc/127
  const first=Math.max(0,Math.floor((y-r)*span/arc))
  const last=Math.min(span-1,Math.floor((y+dy+r)*span/arc))
  // Intersect the swept brush with each latitude once. Long, tightly
  // zigzagging paths thus cost at most one pass down a tile per line.
  for(let i=first;i<=last;i++){
    const h=heights[i+edge]-y,radial=radii[i+edge]
    if(h< -r||h>dy+r)continue
    let left,right
    if(!dy){
      const reach=brushReach(radial,r,h)
      left=x+Math.min(0,du)-reach
      right=x+Math.max(0,du)+reach
    }else{
      // The brush's left and right tangencies are offset perpendicular
      // to the line in millimetres. Clamp to its two circular end caps.
      const dx=du*2*Math.PI*radial/span
      const offset=r*dx/Math.sqrt(dx*dx+dy*dy)
      const start=Math.max(0,Math.min(dy,h-offset))
      const end=Math.max(0,Math.min(dy,h+offset))
      left=x+du*start/dy-brushReach(radial,r,h-start)
      right=x+du*end/dy+brushReach(radial,r,h-end)
    }
    const row=i*span
    left=Math.round(left)
    const count=Math.round(right)-left
    if(count>=span){
      pixels.fill(ink,row,row+span)
    }else{
      const from=(left+span)%span,to=from+count
      pixels.fill(ink,row+from,row+Math.min(to,span))
      if(to>span)pixels.fill(ink,row,row+to-span)
    }
  }
}

function measure(base,paint){
  const palette=[base],draws=parts.map(()=>[])
  readPaint(paint,(color,size,path)=>{
    const ink=palette.push(parseInt(color.slice(1),16))-1,r=BRUSH_MM[size]/2
    for(let i=0;i<path.length;i++){
      const a=path[i],b=path[i+1]
      if(a.part===b?.part)draws[a.part].push({a,b,r,ink})
      else if(a.part!==path[i-1]?.part)draws[a.part].push({a,b:a,r,ink})
    }
  })
  const area=new Float64Array(palette.length)
  for(let part=0;part<parts.length;part++){
    const surface=surfaces[part]
    if(!draws[part].length){
      area[0]+=surface.total
      continue
    }
    pixels.fill(0)
    for(const {a,b,r,ink} of draws[part])line(parts[part],a,b,r,ink)
    for(let row=0;row<span;row++){
      const weight=surface.area[row]
      for(let i=row*span;i<(row+1)*span;i++)area[pixels[i]]+=weight
    }
  }
  // Sum final pixels only. An eraser is a stroke in the base colour and
  // identical RGB strokes, including differently cased hex, share one entry.
  const colors=new Map()
  let total=0
  for(let i=0;i<palette.length;i++)if(area[i]){
    const rgb=palette[i]
    colors.set(rgb,(colors.get(rgb)??0)+area[i])
    total+=area[i]
  }
  let used=0
  return Object.freeze(Array.from(colors,([rgb,value],i)=>{
    const weight=i===colors.size-1?1-used:value/total
    used+=weight
    return Object.freeze({rgb,weight})
  }))
}

// Persist across restored checkpoint objects, without retaining room data.
const cache=new Map()
export function coverage(color,paint){
  const base=parseInt(color.slice(1),16)
  if(typeof paint!=='string'||!paint||paint.length>PAINT_LIMIT)return [{rgb:base,weight:1}]
  const key=base+'|'+paint
  const result=cache.get(key)??measure(base,paint)
  cache.delete(key)
  cache.set(key,result)
  if(cache.size>32)cache.delete(cache.keys().next().value)
  return result
}
