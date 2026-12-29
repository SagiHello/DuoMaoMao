import * as T from 'three'
import {standing} from './poses.mjs'
import {BRUSH_MM,readPaint} from './paint.mjs'

// Every body segment keeps one tile as the player moves and folds. Two
// texels around each edge extend the brush across the seam without bleeding
// into the next body part, including under bilinear filtering.
const tile=128,edge=2,span=tile-2*edge,width=4*tile
const clamp=T.MathUtils.clamp,pi=Math.PI
const parts=standing.parts.map(({a,b,r},i)=>({
  x:i%4*tile,y:(i>>2)*tile,
  radius:r*1000,arc:1000*(pi*r+Math.hypot(...a.map((x,k)=>x-b[k])))
}))

// Use arc length down each capsule. The default lathe UVs devote nearly
// the entire image to its two end caps and squeeze the long middle section.
export function mapPartUV(geo,part,r,length){
  const {uv,position}=geo.attributes,{x,y}=parts[part]
  const half=length/2,total=length+pi*r
  for(let i=0;i<uv.count;i++){
    const h=position.getY(i)
    const d=Math.abs(h)>half
      ?r*Math.acos(clamp((Math.abs(h)-half)/r,0,1))
      :total/2-Math.abs(h)
    const v=h<0?1-d/total:d/total
    uv.setXY(i,(x+edge+clamp(uv.getX(i),0,1)*span)/width,(y+edge+v*span)/width)
  }
}
export function paintPoint(uv){
  const x=uv.x*width,y=uv.y*width
  const part=Math.floor(y/tile)*4+Math.floor(x/tile)
  const local=n=>clamp(Math.round((n%tile-edge)*127/span),0,127)
  return {part,u:local(x),v:local(y)}
}

const rgba=hex=>{
  const n=parseInt(hex.slice(1),16)
  return new Uint32Array(Uint8Array.of(n>>16,n>>8,n,255).buffer)[0]
}

export class PaintSurface {
  constructor(){
    this.pixels=new Uint32Array(width*width)
    this.texture=new T.DataTexture(new Uint8Array(this.pixels.buffer),width,width)
    this.texture.colorSpace=T.SRGBColorSpace
    this.texture.minFilter=this.texture.magFilter=T.LinearFilter
  }
  reset(base,paint){
    this.pixels.fill(rgba(base))
    readPaint(paint,(...args)=>this.stroke(...args))
    this.texture.needsUpdate=true
  }
  stroke(color,size,path){
    const ink=rgba(color),radius=BRUSH_MM[size]/2
    let prev
    for(const p of path){
      if(prev?.part===p.part){
        let du=p.u-prev.u
        du-=127*Math.round(du/127)
        const dv=p.v-prev.v,steps=Math.ceil(Math.max(Math.abs(du),Math.abs(dv))/Math.max(1,radius*.5))
        for(let k=1;k<steps;k++)this.dab(p.part,prev.u+du*k/steps,prev.v+dv*k/steps,radius,ink)
      }
      this.dab(p.part,p.u,p.v,radius,ink)
      prev=p
    }
    this.texture.needsUpdate=true
  }
  dab(part,u,v,r,ink){
    const {x,y,radius,arc}=parts[part]
    const cx=edge+((u+127)%127)*span/127,cy=edge+v*span/127,ry=r*span/arc
    const first=Math.max(0,Math.floor(cy-ry)),last=Math.min(tile-1,Math.ceil(cy+ry))
    for(let iy=first;iy<=last;iy++){
      const h=clamp((iy+.5-edge)/span,0,1)*arc
      const dy=h-v*arc/127
      if(Math.abs(dy)>r)continue
      // A fixed brush covers a larger angle as the circumference tends to
      // zero at the pole. Fill all longitudes at the two pole vertices.
      const radial=radius*Math.sin(Math.min(pi/2,h/radius,(arc-h)/radius))
      const dx=radial<.001?span:Math.max(.65,span*Math.sqrt(r*r-dy*dy)/(2*pi*radial))
      const off=(y+iy)*width+x
      if(dx>=span/2){
        this.pixels.fill(ink,off,off+tile)
        continue
      }
      for(let mid=cx-span;mid<=cx+span;mid+=span){
        const left=Math.max(0,Math.round(mid-dx)),right=Math.min(tile,Math.round(mid+dx))
        if(right>left)this.pixels.fill(ink,off+left,off+right)
      }
    }
  }
}

// All meshes of one figure share its atlas. Plain figures do not allocate
// any texture, even if their base colour changes.
export function applyPaint(model,color,paint){
  let atlas=model.userData.atlas
  if(paint){
    atlas??=new PaintSurface()
    atlas.reset(color,paint)
  }else if(atlas){
    atlas.texture.dispose()
    atlas=null
  }
  model.userData.atlas=atlas
  for(const {material} of model.children){
    material.color.set(atlas?'#ffffff':color)
    const map=atlas?.texture??null
    if(map!==material.map){
      material.map=map
      material.needsUpdate=true
    }
  }
}
