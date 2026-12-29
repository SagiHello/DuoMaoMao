// Each prop can occupy several boxes in the spatial grid. Only build the
// rendered convex pieces after a broad-phase box is actually reached.
import {hulls} from './hulls.mjs'

const cache=new WeakMap()
const tolerance=1e-6
function parts(o){
  if(!cache.has(o))cache.set(o,hulls(o))
  return cache.get(o)
}
export const dot=(u,v)=>u.x*v.x+u.y*v.y+u.z*v.z
export const scaled=(u,v,t)=>({x:u.x+v.x*t,y:u.y+v.y*t,z:u.z+v.z*t})
export const diff=(u,v)=>({x:u.x-v.x,y:u.y-v.y,z:u.z-v.z})
export function pinFor(n){
  const x=Math.abs(n.x),y=Math.abs(n.y),z=Math.abs(n.z)
  const k=x>=y&&x>=z?'x':y>=z?'y':'z'
  return k+(n[k]>0?'+':'-')
}
export function direction(pin){
  const v={x:0,y:0,z:0}
  v[pin[0]]=pin[1]==='+'?1:-1
  return v
}

// Intersect a ray with the interval inside each convex piece. The margin
// applies to the camera only. Shots and placement use the visible planes.
export function traceObject(object,origin,dir,limit,margin=0){
  let hit
  piece:for(const hull of parts(object)){
    let near=0,far=limit,plane
    for(const n of hull){
      const outside=dot(n,origin)-n.d-margin,rate=dot(n,dir)
      if(Math.abs(rate)<1e-11){
        if(outside>1e-10)continue piece
      }else if(rate>0)far=Math.min(far,-outside/rate)
      else if(-outside/rate>near){near=-outside/rate;plane=n}
      if(near>far+1e-10||near>=limit)continue piece
    }
    hit={t:near,hull,plane}
    limit=near
    if(!near)break
  }
  return hit
}

// At a shared edge two faces can have precisely the same intersection
// distance. Match the stored normal instead of letting round-off pick one.
export function faceAt(object,point,normal){
  for(const hull of parts(object)){
    const plane=hull.find(n=>dot(normal,n)>1-1e-10&&Math.abs(dot(point,n)-n.d)<tolerance)
    if(plane&&hull.every(n=>dot(n,point)<=n.d+tolerance))return {hull,plane}
  }
  return null
}

// A capsule can intersect a convex piece only if its centre segment
// enters every supporting half-space expanded by the capsule radius.
// Near sharp convex edges this errs on the side of leaving clearance.
export function intersectsPose(object,origin,segments,travel){
  for(const hull of parts(object)){
    bone:for(const {a,b,r} of segments){
      let start=0,end=1
      for(const n of hull){
        const offset=dot(n,origin)-n.d-r+tolerance+(travel?Math.min(0,dot(n,travel)):0)
        const l=offset+dot(n,a),h=offset+dot(n,b)
        if(l>=0&&h>=0)continue bone
        if(l>0)start=Math.max(start,l/(l-h))
        if(h>0)end=Math.min(end,l/(l-h))
        if(start>=end)continue bone
      }
      return true
    }
  }
  return false
}

// Return the extreme cap points in the direction of the support. Every
// pose has at least one limb, its head or its torso at this distance.
export function restingPoints(s,normal){
  const list=[]
  let edge=Infinity
  for(const {a,b,r} of s.segments)for(const p of [a,b]){
    const x=dot(p,normal)-r
    if(x<edge-tolerance){list.length=0;edge=x}
    if(x<=edge+tolerance)list.push(scaled(p,normal,-r))
  }
  return list
}

// Project a desired cap onto the selected facet. On a very narrow facet,
// travel toward the original visible hit just far enough to stay on it.
export function onFace(point,cap,{hull,plane}){
  const projected=scaled(cap,plane,plane.d-dot(plane,cap))
  const slide=diff(projected,point)
  let t=1
  for(const n of hull){
    if(n===plane)continue
    const speed=dot(n,slide)
    if(speed>1e-10)t=Math.min(t,Math.max(0,(n.d-dot(n,point))/speed))
  }
  return scaled(point,slide,t)
}
