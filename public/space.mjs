// Metres. Player coordinates refer to the centre of the footprint, at its base.
import {shapes,standing} from './world.mjs'
import {detailBoxes} from './surfaces.mjs'
import {dot,diff,scaled,direction,pinFor,traceObject,faceAt,intersectsPose,restingPoints,onFace} from './contact.mjs'

export const X=10,Z=8,Y=5,EPS=1e-6
export const hunterSize={w:.62,h:1.68,d:.62}
// Looking around must leave the pose fixed. Older snapshots only store yaw.
export const bodyYaw=p=>p.bodyYaw??p.yaw
const bounds=new WeakMap()
export function size(p){
  if(p.role==='hunter')return hunterSize
  const pose=shapes[p.shape]||standing
  if(!(p.pin||p.tight)||!Number.isFinite(p.bodyYaw))return pose
  const cached=bounds.get(p)
  if(cached?.pose===pose&&cached.yaw===p.bodyYaw)return cached.size
  const size=poseBounds(pose,p.bodyYaw)
  bounds.set(p,{pose,yaw:p.bodyYaw,size})
  return size
}
const axes=['x','y','z']
const lo={x:-X,y:0,z:-Z},hi={x:X,y:Y,z:Z}
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))

// The walking envelope must allow for arms swinging at every heading.
// A mounted figure is still, so use the actual oriented capsule extents.
// Preserve w/d as the conservative envelope used for shotgun culling.
export function poseBounds(pose,yaw=0){
  const c=Math.cos(yaw),s=Math.sin(yaw)
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
  const transform=(pt,r)=>{
    const x=c*pt[0]+s*pt[2],z=c*pt[2]-s*pt[0]
    x0=Math.min(x0,x-r);x1=Math.max(x1,x+r)
    z0=Math.min(z0,z-r);z1=Math.max(z1,z+r)
    return {x,y:pt[1],z}
  }
  const segments=pose.parts.map(({a,b,r})=>({a:transform(a,r),b:transform(b,r),r}))
  return {...pose,x0,x1,y0:0,y1:pose.h,z0,z1,segments}
}

export function faceOffset(s,pin){
  const axis=pin[0],positive=pin[1]==='+'
  return s[axis+(positive?'0':'1')]??(axis==='y'?(positive?0:s.h):(positive?-1:1)*(axis==='x'?s.w:s.d)/2)
}

// A cached one-metre grid for walking. Include a margin for a whole physics
// step and the widest pose, so a sweep never skips a neighbouring cell.
const grids=new WeakMap()
export function nearby(boxes,x,z){
  if(boxes.length<120||x>=X||x< -X||z>=Z||z< -Z)return boxes
  let grid=grids.get(boxes)
  if(!grid){
    grid=Array.from({length:4*X*Z},()=>[])
    for(const b of boxes){
      const i0=Math.max(0,Math.floor(b.x0+X-.5)),i1=Math.min(X*2-1,Math.floor(b.x1+X+.5))
      const j0=Math.max(0,Math.floor(b.z0+Z-.5)),j1=Math.min(Z*2-1,Math.floor(b.z1+Z+.5))
      for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++)grid[i+2*X*j].push(b)
    }
    grids.set(boxes,grid)
  }
  return grid[Math.floor(x+X)+2*X*Math.floor(z+Z)]||boxes
}

export function fits(boxes,x,y,z,s,travel){
  let l=x+(s.x0??-s.w/2),r=x+(s.x1??s.w/2),n=z+(s.z0??-s.d/2),f=z+(s.z1??s.d/2)
  let bottom=y,top=y+s.h
  if(travel){
    l+=Math.min(0,travel.x);r+=Math.max(0,travel.x)
    n+=Math.min(0,travel.z);f+=Math.max(0,travel.z)
    bottom+=Math.min(0,travel.y);top+=Math.max(0,travel.y)
  }
  if(l < -X-EPS||r > X+EPS||n < -Z-EPS||f > Z+EPS||bottom < -EPS||top > Y+EPS)return false
  let checked
  for(const b of nearby(boxes,x,z)){
    if(l>=b.x1-EPS||r<=b.x0+EPS||n>=b.z1-EPS||f<=b.z0+EPS||bottom>=b.y1-EPS||top<=b.y0+EPS)continue
    if(!s.segments||!b.object)return false
    if(checked?.has(b.object))continue
    if(intersectsPose(b.object,{x,y,z},s.segments,travel))return false
    checked??=new Set()
    checked.add(b.object)
  }
  return true
}

export function lowFloor(boxes,x,z,s){
  let floor=0
  for(const b of nearby(boxes,x,z)){
    if(b.y1<=.1&&x-s.w/2<b.x1-EPS&&x+s.w/2>b.x0+EPS&&z-s.d/2<b.z1-EPS&&z+s.d/2>b.z0+EPS)
      floor=Math.max(floor,b.y1)
  }
  return floor
}

// First contact against the same surfaces for bullets, the camera and placement.
// Passing a record requests the outward face as well as the distance.
export function sceneRay(boxes,o,d,contact,margin=0){
  let t=Infinity,face,checked,hitBox,hit
  for(const k of axes){
    if(Math.abs(d[k])<1e-10)continue
    const distance=((d[k]>0?hi[k]-margin:lo[k]+margin)-o[k])/d[k]
    if(distance<t){t=distance;face=k}
  }
  const ix=1/d.x,iy=1/d.y,iz=1/d.z
  const flatX=Math.abs(d.x)<1e-10,flatY=Math.abs(d.y)<1e-10,flatZ=Math.abs(d.z)<1e-10
  const endX=o.x+d.x*t,endZ=o.z+d.z*t,endY=o.y+d.y*t
  const x0=Math.min(o.x,endX),x1=Math.max(o.x,endX),z0=Math.min(o.z,endZ),z1=Math.max(o.z,endZ)
  const y0=Math.min(o.y,endY),y1=Math.max(o.y,endY)
  for(const b of boxes){
    if(x0>b.x1+margin||x1<b.x0-margin||z0>b.z1+margin||z1<b.z0-margin||y0>b.y1+margin||y1<b.y0-margin)continue
    // Direct slab access keeps repeated scatter and visibility rays cheap.
    // Parallel axes must not multiply a zero offset by an infinite inverse.
    if((flatX&&(o.x<b.x0-margin||o.x>b.x1+margin))||(flatY&&(o.y<b.y0-margin||o.y>b.y1+margin))||
       (flatZ&&(o.z<b.z0-margin||o.z>b.z1+margin)))continue
    const ax=flatX?-Infinity:(b.x0-margin-o.x)*ix,bx=flatX?Infinity:(b.x1+margin-o.x)*ix
    const ay=flatY?-Infinity:(b.y0-margin-o.y)*iy,by=flatY?Infinity:(b.y1+margin-o.y)*iy
    const az=flatZ?-Infinity:(b.z0-margin-o.z)*iz,bz=flatZ?Infinity:(b.z1+margin-o.z)*iz
    const tx=Math.min(ax,bx),ty=Math.min(ay,by),tz=Math.min(az,bz)
    const near=Math.max(0,tx,ty,tz)
    if(near>=t||near>Math.min(Math.max(ax,bx),Math.max(ay,by),Math.max(az,bz)))continue
    if(b.object){
      if(checked?.has(b.object))continue
      checked??=new Set()
      checked.add(b.object)
      const precise=traceObject(b.object,o,d,t,margin)
      if(!precise)continue
      hitBox=b;hit=precise;t=precise.t
      continue
    }
    hitBox=b;hit=undefined;t=near
    // Preserve X/Y/Z tie order at corners and no face for an interior origin.
    face=near===0?undefined:near===tx?'x':near===ty?'y':'z'
  }
  if(contact){
    if(hitBox)contact.box=hitBox
    if(hit?.plane)Object.assign(contact,{pin:pinFor(hit.plane),plane:hit.plane,hull:hit.hull})
    else if(!hit&&face)contact.pin=face+(d[face]<0?'+':'-')
  }
  return t
}

// The browser submits a ray, never a trusted player position. The server
// repeats the first-hit and whole-pose clearance tests on its own map.
export function placement(map,p,eye,dir,yaw=bodyYaw(p)??0,trace){
  if(!eye||!dir||!axes.every(k=>Number.isFinite(eye[k])&&eye[k]>lo[k]&&eye[k]<hi[k]&&Number.isFinite(dir[k])))return null
  const length=Math.hypot(dir.x,dir.y,dir.z)
  if(Math.abs(length-1)>.0001||!Number.isFinite(yaw)||p.role!=='hider')return null
  const boxes=detailBoxes(map),contact={}
  const t=sceneRay(boxes,eye,dir,contact)
  if(trace)trace.distance=t
  if(!contact.pin||t<.001)return null
  const point={}
  for(const k of axes)point[k]=eye[k]+dir[k]*t
  const heading=yaw%(2*Math.PI)
  return mount(boxes,poseBounds(shapes[p.shape]||standing,heading),heading,point,contact)
}

// At least one real endpoint of the figure must rest on the chosen face.
// On narrow ledges or trim, shift tangentially only as far as necessary.
function mount(boxes,s,yaw,point,contact){
  const {pin,box,plane}=contact
  const axis=pin[0],n=plane||direction(pin)
  const center={x:point.x,y:point.y-s.h/2,z:point.z}
  const points=restingPoints(s,n)
  if(plane){
    const normal={x:n.x,y:n.y,z:n.z}
    let cost=Infinity,result=null
    for(const offset of points){
      const desired=scaled(center,offset,1)
      // At a seam another segment of the same ring can crowd the cap.
      // Also try the original visible point, away from the shared edge.
      for(const support of [onFace(point,desired,contact),point]){
        const at=diff(support,offset)
        const step=diff(center,at),distance=dot(step,step)
        if(distance>=cost||!fits(boxes,at.x,at.y,at.z,s))continue
        cost=distance
        result={...at,pin,bodyYaw:yaw,normal}
      }
    }
    return result
  }
  center[axis]=point[axis]-faceOffset(s,pin)
  const candidates=[]
  for(const offset of points){
    const at={...center,pin,bodyYaw:yaw,normal:null}
    let cost=0
    for(const k of axes){
      if(k===axis)continue
      let low=lo[k]-s[k+'0'],high=hi[k]-s[k+'1']
      if(box){
        low=Math.max(low,box[k+'0']-offset[k])
        high=Math.min(high,box[k+'1']-offset[k])
      }
      if(low>high+EPS){cost=Infinity;break}
      at[k]=clamp(center[k],low,high)
      cost+=(center[k]-at[k])**2
    }
    if(!Number.isFinite(cost))continue
    if(!cost){
      if(fits(boxes,at.x,at.y,at.z,s))return at
    }else candidates.push({at,cost})
  }
  for(const {at} of candidates.sort((a,b)=>a.cost-b.cost)){
    if(fits(boxes,at.x,at.y,at.z,s))return at
  }
  return null
}

// Check an actual extremity against the visible surface. At an edge the
// same point can belong to two facets with different dominant axes.
export function supportFace(boxes,p,s=size(p)){
  if(!p.pin||!s.segments)return null
  const pin=p.pin,n=p.normal||direction(pin),axis=pin[0]
  const side=axis+(pin[1]==='+'?'1':'0')
  const local=nearby(boxes,p.x,p.z)
  for(const offset of restingPoints(s,n)){
    const point=scaled(p,offset,1)
    if(!p.normal&&Math.abs(point[axis]-(pin[1]==='+'?lo:hi)[axis])<EPS)return {pin,point}
    for(const box of local){
      if(point.x<box.x0-EPS||point.x>box.x1+EPS||point.y<box.y0-EPS||point.y>box.y1+EPS||
         point.z<box.z0-EPS||point.z>box.z1+EPS)continue
      if(box.object&&p.normal){
        const facet=faceAt(box.object,point,n)
        if(facet)return {pin,point,box,...facet}
      }else if(!box.object&&!p.normal&&Math.abs(point[axis]-box[side])<EPS)return {pin,point,box}
    }
  }
  return null
}

// On curved props the resting pose may be inside the coarse walking box.
// Move outward just far enough to clear it and test the entire swept pose,
// so detaching cannot carry the player through an adjacent thin divider.
function clearSurface(boxes,p,s,old,n){
  const rx=s.w/2,rz=s.d/2
  const exit=(low,high,x,dir)=>dir>EPS?(high-x)/dir:dir< -EPS?(low-x)/dir:Infinity
  let distance=0
  while(distance<.25){
    const pos=scaled(p,n,distance)
    let next=distance
    for(const b of boxes){
      if(pos.x-rx>=b.x1-EPS||pos.x+rx<=b.x0+EPS||pos.z-rz>=b.z1-EPS||pos.z+rz<=b.z0+EPS||
         pos.y>=b.y1-EPS||pos.y+s.h<=b.y0+EPS)continue
      next=Math.max(next,Math.min(exit(b.x0-rx,b.x1+rx,p.x,n.x),
        exit(b.y0-s.h,b.y1,p.y,n.y),exit(b.z0-rz,b.z1+rz,p.z,n.z)))
    }
    if(next<=distance+EPS){
      return fits(boxes,pos.x,pos.y,pos.z,s)&&fits(boxes,p.x,p.y,p.z,old,diff(pos,p))?pos:null
    }
    distance=next
  }
  return null
}

// The wider walking envelope can require a small shift on both axes in
// corners. Keep the whole original pose inside this envelope.
export function releasePoint(boxes,p){
  const s=shapes[p.shape]||standing
  if(fits(boxes,p.x,p.y,p.z,s))return {x:p.x,y:p.y,z:p.z}
  const close=nearby(boxes,p.x,p.z),old=size(p),rx=s.w/2,rz=s.d/2
  const xs=new Set([clamp(p.x,-X+rx,X-rx)]),zs=new Set([clamp(p.z,-Z+rz,Z-rz)])
  for(const b of close){
    if(p.y+s.h<=b.y0+EPS||p.y>=b.y1-EPS)continue
    if(p.x+rx>b.x0&&p.x-rx<b.x1){
      if(p.x+old.x1<=b.x0+EPS)xs.add(b.x0-rx)
      if(p.x+old.x0>=b.x1-EPS)xs.add(b.x1+rx)
    }
    if(p.z+rz>b.z0&&p.z-rz<b.z1){
      if(p.z+old.z1<=b.z0+EPS)zs.add(b.z0-rz)
      if(p.z+old.z0>=b.z1-EPS)zs.add(b.z1+rz)
    }
  }
  let cost=Infinity,result=null
  for(const x of xs)for(const z of zs){
    const d=(x-p.x)**2+(z-p.z)**2
    if(d>=cost||x-rx>p.x+old.x0+EPS||x+rx<p.x+old.x1-EPS||
       z-rz>p.z+old.z0+EPS||z+rz<p.z+old.z1-EPS)continue
    if(fits(close,x,p.y,z,s)){result={x,y:p.y,z};cost=d}
  }
  if(result)return result
  const n=p.normal||direction(p.pin)
  const straight=clearSurface(close,p,s,old,n)
  if(straight)return straight
  // A second prop can block the normal at a corner. Try short diagonal
  // paths out of it, keeping the same swept-pose collision check.
  for(const k of axes)for(const sign of [-1,1]){
    const d={...n,[k]:n[k]+sign},length=Math.hypot(d.x,d.y,d.z)
    if(length<EPS)continue
    const out=clearSurface(close,p,s,old,{x:d.x/length,y:d.y/length,z:d.z/length})
    if(!out)continue
    const delta=diff(out,p),dist=dot(delta,delta)
    if(dist<cost){cost=dist;result=out}
  }
  return result
}

// Upgrade a still-running round saved with a circular clearance radius.
// The old centre was outside all object bounds, giving a safe ray origin.
export function restoreSupport(boxes,p){
  const pose=shapes[p.shape]||standing,n=direction(p.pin),dir=scaled({x:0,y:0,z:0},n,-1)
  const eye={x:p.x,y:p.y+pose.h/2,z:p.z},contact={}
  const t=sceneRay(boxes,eye,dir,contact)
  if(!contact.pin||t>.25)return null
  return mount(boxes,poseBounds(pose,p.yaw),p.yaw,scaled(eye,dir,t),contact)
}

export function changePose(boxes,p,s){
  const old=size(p)
  let {x,y,z}=p
  if(p.pin&&Number.isFinite(p.bodyYaw)){
    if(old.parts===s.parts)return fits(boxes,x,y,z,old)?{x,y,z}:null
    const k=p.pin[0],point={x,y:y+old.h/2,z}
    point[k]=p[k]+faceOffset(old,p.pin)
    const face=supportFace(boxes,p,old)
    return face&&mount(boxes,poseBounds(s,p.bodyYaw),p.bodyYaw,face.plane?face.point:point,face)
  }
  // Between a tight drop and the first place there is room to turn,
  // changing paint must not try to inflate the walking envelope either.
  if(p.tight)return fits(boxes,x,y,z,poseBounds(s,bodyYaw(p)))?{x,y,z}:null
  // Resizing on the underside of a shelf or a wall must keep contact.
  if(p.pin==='y-')y+=old.h-s.h
  if(p.pin?.[0]==='x')x+=(s.w-old.w)*(p.pin==='x+'?.5:-.5)
  if(p.pin?.[0]==='z')z+=(s.d-old.d)*(p.pin==='z+'?.5:-.5)
  x=clamp(x,-X+s.w/2,X-s.w/2)
  z=clamp(z,-Z+s.d/2,Z-s.d/2)
  return fits(boxes,x,y,z,s)?{x,y,z}:null
}

// Local -Z is forward. Rotate the ray into the pose's local coordinates,
// then intersect the head sphere and rounded limb segments analytically.
export function playerRay(p,o,d){
  const body=size(p),yaw=bodyYaw(p),c=Math.cos(yaw),s=Math.sin(yaw)
  const x=o.x-p.x,z=o.z-p.z
  const ox=c*x-s*z,oy=o.y-p.y,oz=s*x+c*z
  const dx=c*d.x-s*d.z,dy=d.y,dz=s*d.x+c*d.z
  let t=Infinity
  for(const {a,b,r} of body.parts){
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2]
    const vx=ox-a[0],vy=oy-a[1],vz=oz-a[2]
    const uu=ux*ux+uy*uy+uz*uz,uv=ux*vx+uy*vy+uz*vz
    const ud=ux*dx+uy*dy+uz*dz,vd=vx*dx+vy*dy+vz*dz
    const vv=vx*vx+vy*vy+vz*vz-r*r
    if(uu>0){
      const A=uu-ud*ud,B=uu*vd-uv*ud,C=uu*vv-uv*uv
      if(C<=0&&uv>=0&&uv<=uu)return 0
      const disc=B*B-A*C
      if(A>1e-12&&disc>=0){
        const hit=(-B-Math.sqrt(disc))/A,along=uv+hit*ud
        if(hit>=0&&along>=0&&along<=uu)t=Math.min(t,hit)
      }
    }
    for(const end of [0,1]){
      const proj=vd-end*ud,dist=vv+end*(uu-2*uv)
      if(dist<=0)return 0
      const disc=proj*proj-dist
      if(disc>=0&&proj<0)t=Math.min(t,-proj-Math.sqrt(disc))
    }
  }
  return t
}

export function headCenter(p){
  const [x,y,z]=size(p).parts[0].a
  const yaw=bodyYaw(p),c=Math.cos(yaw),s=Math.sin(yaw)
  return {x:p.x+c*x+s*z,y:p.y+y,z:p.z-s*x+c*z}
}
