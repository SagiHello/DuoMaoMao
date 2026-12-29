// Hunters navigate using coarse solids. The smaller hiders can fit between
// shelves, under the car and through rings, so use the drawn parts instead.
// This is shared by the server and browser without loading Three.js on D1.
import {world} from './world.mjs'

const cache=new Map()
const halfPi=Math.PI/2
const {cos,sin,abs,max,min,ceil}=Math

// Columns of the same YXZ rotation used by buildRoom in render.mjs.
function axes({rx=0,ry=0,rz=0}){
  const cx=cos(rx),sx=sin(rx),cy=cos(ry),sy=sin(ry),cz=cos(rz),sz=sin(rz)
  return [
    [cy*cz+sy*sx*sz,cx*sz,cy*sx*sz-sy*cz],
    [sy*sx*cz-cy*sz,cx*cz,cy*sx*cz+sy*sz],
    [sy*cx,-sx,cy*cx]
  ]
}

function addObject(boxes,o){
  const [u,v,w]=axes(o)
  const color=(o.color||o.bg).replace(/^!/,'')
  const precise=(o.type!=='box'&&o.type!=='label')||o.r||o.rx||o.ry||o.rz
  // Convert a local box given by its centre and half-extents to a world
  // AABB. Clamp to the room: the floor, walls and ceiling are separate.
  function add(x,y,z,a,b,c,pad=0){
    const center=i=>u[i]*x+v[i]*y+w[i]*z
    const half=i=>abs(u[i])*a+abs(v[i])*b+abs(w[i])*c+pad
    const X=o.x+center(0),Y=o.y+center(1),Z=o.z+center(2)
    const W=half(0),H=half(1),D=half(2)
    const x0=max(-10,X-W),x1=min(10,X+W),y0=max(0,Y-H),y1=min(5,Y+H),z0=max(-8,Z-D),z1=min(8,Z+D)
    if(x1>x0&&y1>y0&&z1>z0)boxes.push({x0,x1,y0,y1,z0,z1,color,object:precise?o:undefined})
  }

  // A long diagonal member (easel leg, brace, plant stem) needs several
  // boxes. An unsplit AABB would block much of the empty space beside it.
  function beam(a,b,c){
    const count=(r,d)=>{
      const aligned=max(abs(d[0]),abs(d[1]),abs(d[2]))
      const span=r*Math.sqrt(max(0,1-aligned*aligned))
      return min(20,max(1,ceil(span/.055)))
    }
    const nx=count(a,u),ny=count(b,v),nz=count(c,w)
    const dx=a/nx,dy=b/ny,dz=c/nz
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)for(let k=0;k<nz;k++)
      add((2*i+1-nx)*dx,(2*j+1-ny)*dy,(2*k+1-nz)*dz,dx,dy,dz)
  }

  // Cover a full elliptical cross-section with symmetric overlapping
  // strips. Each strip reaches the widest point of its angular interval.
  function disk(y,h,a,b){
    const count=min(32,ceil(min(a,b)/.075))
    for(let i=0;i<count;i++)
      add(0,y,0,a*cos(i*halfPi/count),h,b*sin((i+1)*halfPi/count))
  }

  if(o.type==='box')beam(o.w/2,o.h/2,o.d/2)
  if(o.type==='label')beam(o.w/2,o.h/2,.0005)
  if(o.type==='cyl'){
    const radius=max(o.rt,o.rb)
    if(radius<.035)return beam(radius,o.h/2,radius)
    const n=max(1,ceil(abs(o.rt-o.rb)/.09))
    for(let i=0;i<n;i++){
      const r=radius-abs(o.rt-o.rb)*i/n
      const y=(i+.5)*o.h/n-o.h/2
      disk(o.rt>o.rb?-y:y,o.h/(2*n),r,r)
    }
  }
  if(o.type==='ball'){
    if(o.h>2*o.w&&o.d<.16)return beam(o.w/2,o.h/2,o.d/2)
    const n=max(1,ceil(min(o.h,max(o.w,o.d))/.2))
    for(let i=0;i<n;i++){
      const r=cos(i*halfPi/n)
      disk(0,sin((i+1)*halfPi/n)*o.h/2,r*o.w/2,r*o.d/2)
    }
  }
  if(o.type==='ring'){
    // Bound each short arc by its chord plus the arc sag and tube radius.
    // This keeps the centre open even for tilted and interlocking rings.
    const n=max(12,ceil(2*Math.PI*o.r/.1))
    const half=Math.PI/n,mid=o.r*cos(half),side=o.r*sin(half)
    for(let i=0;i<n;i++){
      const angle=(2*i+1)*half
      const x=cos(angle),y=sin(angle)
      add(x*mid,y*mid,0,abs(y)*side,abs(x)*side,0,o.t+o.r-mid)
    }
  }
}

export function floorTile(o){
  return o.type==='box'&&!o.shell&&o.y+o.h/2<.009&&o.w>.4&&o.d>.4
}

export function detailBoxes(map){
  if(cache.has(map))return cache.get(map)
  const boxes=[]
  let floor
  for(const o of world(map).objects){
    if(o.shell||(o.type==='label'&&o.bg==='transparent'))continue
    // Coalesce tiled floor finishes, not the separately raised rugs,
    // seams and inspection bay markings. No pose fits in a grout joint.
    if(floorTile(o)){
      floor??={x0:-10,x1:10,z0:-8,z1:8,y0:0,y1:o.y+o.h/2,color:o.color,mergedFloor:true}
    }else addObject(boxes,o)
  }
  if(floor)boxes.push(floor)
  cache.set(map,boxes)
  return boxes
}
