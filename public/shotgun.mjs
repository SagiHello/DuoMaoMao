import {EPS,bodyYaw,playerRay,sceneRay,size} from './space.mjs'

// The same half-angle defines the HUD, pellet pattern and damage cone.
export const SPREAD=Math.tan(6.5*Math.PI/180)
const cosine=1/Math.sqrt(1+SPREAD*SPREAD)

export function aimRay({yaw,pitch}){
  return {x:-Math.sin(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)}
}

// Stratified rings with a per-shot rotation. Clients rebuild the very same
// rays from the sequence number, without sending three floats per pellet.
export function pellets(shot){
  const d=aimRay(shot),c=Math.cos(shot.yaw),s=Math.sin(shot.yaw)
  const rays=[d]
  let seed=shot.seq
  const draw=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  for(const count of [4,8]){
    const rotation=draw()*Math.PI*2
    for(let i=0;i<count;i++){
      const angle=rotation+(i+.48*draw())*Math.PI*2/count
      const r=SPREAD*((count===4?.33:.74)+.26*draw())
      const u=r*Math.cos(angle),v=r*Math.sin(angle),n=1/Math.sqrt(1+r*r)
      rays.push({x:(d.x+c*u+s*d.y*v)*n,y:(d.y+Math.cos(shot.pitch)*v)*n,z:(d.z-s*u+c*d.y*v)*n})
    }
  }
  return rays
}

// An enclosing sphere can only touch the cone when its perpendicular
// distance to the axis is less than the cone width plus its own radius
// projected onto that plane. Keep all borderline boxes for sceneRay.
function inSpread(b,o,d){
  const x=(b.x0+b.x1)*.5-o.x,y=(b.y0+b.y1)*.5-o.y,z=(b.z0+b.z1)*.5-o.z
  const t=x*d.x+y*d.y+z*d.z
  const w=b.x1-b.x0,h=b.y1-b.y0,l=b.z1-b.z0
  const r=.5*Math.sqrt(w*w+h*h+l*l)+EPS
  const reach=SPREAD*t+r/cosine
  return t>=-r&&x*x+y*y+z*z-t*t<=reach*reach
}

// Inflate each box by the pose's half extents and test the segment to
// its centre. Any eye-to-body ray lies inside this swept volume.
function corridor(boxes,o,p,body){
  const w=body.w/2+EPS,h=body.h/2+EPS,l=body.d/2+EPS
  const ix=1/(p.x-o.x||EPS),iy=1/(p.y+body.h/2-o.y||EPS),iz=1/(p.z-o.z||EPS)
  return boxes.filter(b=>{
    const x0=(b.x0-w-o.x)*ix,x1=(b.x1+w-o.x)*ix
    const y0=(b.y0-h-o.y)*iy,y1=(b.y1+h-o.y)*iy
    const z0=(b.z0-l-o.z)*iz,z1=(b.z1+l-o.z)*iz
    return Math.max(0,Math.min(x0,x1),Math.min(y0,y1),Math.min(z0,z1))
      <=Math.min(1,Math.max(x0,x1),Math.max(y0,y1),Math.max(z0,z1))
  })
}

// A miniature can fit entirely between two pellets. Test its head, torso
// and limb centres and tips against the cone, in the pose's actual heading.
// A grazing sphere is checked along the nearest generator of the cone.
function visiblePart(p,o,d,boxes,targets){
  const body=size(p),yaw=bodyYaw(p),c=Math.cos(yaw),s=Math.sin(yaw)
  const dx=p.x-o.x,dy=p.y-o.y,dz=p.z-o.z
  let obstacles
  for(const {a,b,r} of body.parts){
    const samples=a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]?[0]:[.5,0,1]
    for(const f of samples){
      const u=a[0]+(b[0]-a[0])*f,v=a[2]+(b[2]-a[2])*f
      const x=dx+c*u+s*v,y=dy+a[1]+(b[1]-a[1])*f,z=dz-s*u+c*v
      const depth=x*d.x+y*d.y+z*d.z
      if(depth<=0)continue
      const rx=x-depth*d.x,ry=y-depth*d.y,rz=z-depth*d.z
      const radial=Math.hypot(rx,ry,rz)
      if((radial-depth*SPREAD)*cosine>r)continue
      const ratio=radial>depth*SPREAD?SPREAD/radial:1/depth
      const k=1/Math.hypot(1,radial*ratio)
      const ray={x:(d.x+rx*ratio)*k,y:(d.y+ry*ratio)*k,z:(d.z+rz*ratio)*k}
      const t=playerRay(p,o,ray)
      if(!Number.isFinite(t))continue
      obstacles??=corridor(boxes,o,p,body)
      if(t>=sceneRay(obstacles,o,ray)-EPS)continue
      if(targets.some(q=>q!==p&&playerRay(q,o,ray)<t-EPS))continue
      return {ray,t}
    }
  }
}

export function scatter(shot,boxes,players){
  const targets=Array.from(players).filter(p=>p.role==='hider'&&p.hp>0)
  const rays=pellets(shot),contacts=new Map()
  const cover=boxes.filter(b=>inSpread(b,shot,rays[0]))
  let centre
  shot.ranges=rays.map((ray,i)=>{
    let t=sceneRay(cover,shot,ray),victim
    for(const p of targets){
      const hit=playerRay(p,shot,ray)
      if(hit<t-EPS){t=hit;victim=p}
    }
    if(i===0)centre={ray,t}
    if(victim&&!contacts.has(victim))contacts.set(victim,{ray,t})
    return Math.floor(t*1000)
  })
  for(const p of targets){
    if(contacts.has(p))continue
    const contact=visiblePart(p,shot,rays[0],cover,targets)
    if(contact)contacts.set(p,contact)
  }
  // One event per trigger pull. Retain the original primary hit and endpoint
  // for old clients. Extra impact positions and pellet ranges use millimetres.
  const victims=[...contacts.keys()]
  shot.hits=victims.map(p=>p.id)
  shot.kills=victims.filter(p=>p.hp===1).length
  shot.hit=shot.hits[0]||''
  const {ray,t}=contacts.get(victims[0])||centre
  shot.tx=shot.x+ray.x*t
  shot.ty=shot.y+ray.y*t
  shot.tz=shot.z+ray.z*t
  shot.points=[]
  for(const p of victims.slice(1)){
    const {ray,t}=contacts.get(p)
    for(const k of ['x','y','z'])shot.points.push(Math.round((shot[k]+ray[k]*t)*1000))
  }
  return victims
}
