// Shared by the authoritative simulation and the renderer. All dimensions in metres.
import {home,garage} from './home.mjs'
import {gallery,studio} from './arts.mjs'

export const maps = { home:'家庭', garage:'车库', gallery:'画廊', studio:'雕塑室' }
const builders = {home,garage,gallery,studio}
export {standing,shapes} from './poses.mjs'

const cache = new Map()
export function world(map){
  if(cache.has(map)) return cache.get(map)
  let seed=97531
  const objects=[], solids=[]
  function solid(x,y,z,w,h,d,color) {
    solids.push({x,y,z,w,h,d,color:color?.replace(/^!/,'')})
  }
  function box(x,y,z,w,h,d,color,hit=false,ry=0,rx=0,rz=0,r=0) {
    objects.push({type:'box',x,y,z,w,h,d,color,rx,ry,rz,r})
    if(hit) {
      const c=Math.abs(Math.cos(ry)),s=Math.abs(Math.sin(ry))
      solid(x,y,z,w*c+d*s,h,d*c+w*s,color)
    }
  }
  function cyl(x,y,z,rt,rb,h,color,hit=false,n=24,rx=0,ry=0,rz=0) {
    objects.push({type:'cyl',x,y,z,rt,rb,h,color,n,rx,ry,rz})
    const w=2*Math.max(rt,rb)
    if(hit) solid(x,y,z,Math.abs(Math.sin(rz))>.99?h:w,Math.abs(Math.sin(rz))>.99||Math.abs(Math.sin(rx))>.99?w:h,Math.abs(Math.sin(rx))>.99?h:w,color)
  }
  function ball(x,y,z,w,h,d,color,hit=false) {
    objects.push({type:'ball',x,y,z,w,h,d,color})
    if(hit) solid(x,y,z,w,h,d,color)
  }
  function ring(x,y,z,r,t,color,rx=0,ry=0,rz=0) {
    objects.push({type:'ring',x,y,z,r,t,color,rx,ry,rz})
  }
  function shell(floor,back,left,right,front,top) {
    for(const [x,y,z,w,h,d,c] of [[0,-.1,0,20,.2,16,floor],[0,2.5,-8.1,20,5,.2,back],[-10.1,2.5,0,.2,5,16,left],[10.1,2.5,0,.2,5,16,right],[0,2.5,8.1,20,5,.2,front],[0,5.1,0,20,.2,16,top]]){
      objects.push({type:'box',x,y,z,w,h,d,color:c,shell:true})
    }
  }
  function plant(x,y,z,s=1,pot='#F1AC56'){
    cyl(x,y+s*.26,z,.32*s,.235*s,.52*s,pot)
    cyl(x,y+s*.495,z,.34*s,.34*s,.08*s,pot)
    cyl(x,y+s*.54,z,.304*s,.304*s,.012*s,'#523729')
    solid(x,y+.53*s,z,.61*s,1.06*s,.61*s,pot)
    for(let j=0;j<10;j++){
      const a=2.4*j, r=(.28-.019*j)*s, h=(.52+.043*j)*s
      const p={type:'ball',x:x+Math.sin(a)*r,y:y+.53*s+h*.62,z:z+Math.cos(a)*r,
        w:.235*s,h:h*1.17,d:.073*s,color:['#329968','#8FCB47','#50B363','#24836A'][j%4],ry:a,rx:1.08-.1*j}
      objects.push(p)
      cyl(x+Math.sin(a)*r*.31,y+.51*s+h*.2,z+Math.cos(a)*r*.31,.015*s,.022*s,h*.65,'#547E3A',false,6,.6-.05*j,a)
    }
  }
  const label=(text,x,y,z,w,h,fg,bg='transparent',ry=0)=>objects.push({type:'label',text,x,y,z,w,h,fg,bg,ry})
  const random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  builders[map]({box,cyl,ball,ring,plant,shell,label,solid,random})
  // Rounded boxes in one instanced batch all use the first mesh's radius.
  // Record that radius once so the server and the renderer see the same edge.
  const radii=new Map()
  for(const o of objects)if(o.type==='box'&&o.r){
    const ratio=o.r/Math.min(o.w,o.h,o.d)
    const key=(o.shell?'wall':o.color.startsWith('!')?'lit':'normal')+Math.round(Math.min(.48,ratio)*12)
    if(!radii.has(key))radii.set(key,Math.min(.32,ratio))
    o.roundRadius=radii.get(key)
  }
  const data={solids,objects}
  cache.set(map,data)
  return data
}
