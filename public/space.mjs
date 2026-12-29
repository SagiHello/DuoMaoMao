// Metres. Player coordinates refer to the centre of the footprint, at its base.
import {shapes,standing} from './world.mjs'
import {detailBoxes} from './surfaces.mjs'

export const X=10,Z=8,Y=5,EPS=1e-6
export const hunterSize={w:.62,h:1.68,d:.62}
export const size=p=>p.role==='hunter'?hunterSize:shapes[p.shape]||standing
const axes=['x','y','z']
const lo={x:-X,y:0,z:-Z},hi={x:X,y:Y,z:Z}
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))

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

export function fits(boxes,x,y,z,s){
  const l=x-s.w/2,r=x+s.w/2,n=z-s.d/2,f=z+s.d/2
  if(l < -X-EPS||r > X+EPS||n < -Z-EPS||f > Z+EPS||y < -EPS||y+s.h > Y+EPS)return false
  for(const b of nearby(boxes,x,z)){
    if(l<b.x1-EPS&&r>b.x0+EPS&&n<b.z1-EPS&&f>b.z0+EPS&&y<b.y1-EPS&&y+s.h>b.y0+EPS)return false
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
export function sceneRay(boxes,o,d,contact){
  let t=Infinity,face
  for(const k of axes){
    if(Math.abs(d[k])<1e-10)continue
    const distance=((d[k]>0?hi[k]:lo[k])-o[k])/d[k]
    if(distance<t){t=distance;face=k}
  }
  const ix=1/d.x,iy=1/d.y,iz=1/d.z
  const flatX=Math.abs(d.x)<1e-10,flatY=Math.abs(d.y)<1e-10,flatZ=Math.abs(d.z)<1e-10
  const endX=o.x+d.x*t,endZ=o.z+d.z*t,endY=o.y+d.y*t
  const x0=Math.min(o.x,endX),x1=Math.max(o.x,endX),z0=Math.min(o.z,endZ),z1=Math.max(o.z,endZ)
  const y0=Math.min(o.y,endY),y1=Math.max(o.y,endY)
  for(const b of boxes){
    if(x0>b.x1||x1<b.x0||z0>b.z1||z1<b.z0||y0>b.y1||y1<b.y0)continue
    // Direct slab access keeps repeated scatter and visibility rays cheap.
    // Parallel axes must not multiply a zero offset by an infinite inverse.
    if((flatX&&(o.x<b.x0||o.x>b.x1))||(flatY&&(o.y<b.y0||o.y>b.y1))||
       (flatZ&&(o.z<b.z0||o.z>b.z1)))continue
    const ax=flatX?-Infinity:(b.x0-o.x)*ix,bx=flatX?Infinity:(b.x1-o.x)*ix
    const ay=flatY?-Infinity:(b.y0-o.y)*iy,by=flatY?Infinity:(b.y1-o.y)*iy
    const az=flatZ?-Infinity:(b.z0-o.z)*iz,bz=flatZ?Infinity:(b.z1-o.z)*iz
    const tx=Math.min(ax,bx),ty=Math.min(ay,by),tz=Math.min(az,bz)
    const near=Math.max(0,tx,ty,tz)
    if(near>=t||near>Math.min(Math.max(ax,bx),Math.max(ay,by),Math.max(az,bz)))continue
    t=near
    // Preserve X/Y/Z tie order at corners and no face for an interior origin.
    face=near===0?undefined:near===tx?'x':near===ty?'y':'z'
  }
  if(contact&&face)contact.pin=face+(d[face]<0?'+':'-')
  return t
}

// The browser submits a ray, never a trusted player position. The server
// repeats the first-hit and whole-pose clearance tests on its own map.
export function placement(map,p,eye,dir){
  if(!eye||!dir||!axes.every(k=>Number.isFinite(eye[k])&&eye[k]>lo[k]&&eye[k]<hi[k]&&Number.isFinite(dir[k])))return null
  const length=Math.hypot(dir.x,dir.y,dir.z)
  if(Math.abs(length-1)>.0001)return null
  const boxes=detailBoxes(map),s=size(p),at={}
  const t=sceneRay(boxes,eye,dir,at)
  if(!at.pin||t<.001)return null
  for(const k of axes)at[k]=eye[k]+dir[k]*t
  at.y-=s.h/2
  const k=at.pin[0],sign=at.pin[1]==='+'?1:-1
  at[k]+=sign*({x:s.w,y:s.h,z:s.d}[k]/2)
  at.x=clamp(at.x,-X+s.w/2,X-s.w/2)
  at.y=clamp(at.y,0,Y-s.h)
  at.z=clamp(at.z,-Z+s.d/2,Z-s.d/2)
  return fits(boxes,at.x,at.y,at.z,s)?at:null
}

export function changePose(boxes,p,s){
  const old=size(p)
  let {x,y,z}=p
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
  const body=size(p),c=Math.cos(p.yaw),s=Math.sin(p.yaw)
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
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
  return {x:p.x+c*x+s*z,y:p.y+y,z:p.z-s*x+c*z}
}
