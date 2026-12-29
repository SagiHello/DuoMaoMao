// Collision planes for the instanced room meshes. A point p is inside a
// convex piece when n·p <= d for every plane of that piece. Distances and
// unit normals are in world space. No renderer or mesh allocation is needed.
const {sin,cos,PI}=Math

function planeTransform({x:ox,y:oy,z:oz,rx=0,ry=0,rz=0}){
  const cx=cos(rx),sx=sin(rx),cy=cos(ry),sy=sin(ry),cz=cos(rz),sz=sin(rz)
  // Columns of the renderer's YXZ rotation. Callers have already applied
  // the inverse scale to local plane normals for non-uniform instances.
  const ux=cy*cz+sy*sx*sz,uy=cx*sz,uz=cy*sx*sz-sy*cz
  const vx=sy*sx*cz-cy*sz,vy=cx*cz,vz=cy*sx*cz+sy*sz
  const wx=sy*cx,wy=-sx,wz=cy*cx
  return (a,b,c,d)=>{
    const k=1/Math.sqrt(a*a+b*b+c*c)
    const x=(a*ux+b*vx+c*wx)*k,y=(a*uy+b*vy+c*wy)*k,z=(a*uz+b*vz+c*wz)*k
    return {x,y,z,d:d*k+x*ox+y*oy+z*oz}
  }
}

// Each pair of adjacent latitude rings on the 16 × 12 sphere produces
// planar trapezoids (triangles at the poles). Project each longitude onto
// its chord bisector to recover the true plane instead of a tangent sphere.
const sphere=[]
for(let i=0;i<16;i++){
  const phi=(2*i+1)*PI/16
  for(let j=0;j<12;j++){
    const theta=(j+.5)*PI/12,r=sin(theta)/cos(PI/16)
    sphere.push([-cos(phi)*r,cos(theta),sin(phi)*r,.5*cos(PI/24)])
  }
}

// RoundedBoxGeometry(1,1,1,2,r) uses a 5 × 5 face grid. After removing
// the central strip the corner directions are permutations of (2,i,j)
// normalized to a sphere. Compute the supporting edge and corner planes
// once by symmetry, with separate offsets for the inner cube and radius.
const bevels=[]
function mirrors([a,b,c],point){
  const inner=a+b+c,outer=a*point[0]+b*point[1]+c*point[2]
  for(const [x,y,z] of [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]]){
    for(const nx of x?[-x,x]:[0])for(const ny of y?[-y,y]:[0])for(const nz of z?[-z,z]:[0]){
      bevels.push([nx,ny,nz,inner,outer])
    }
  }
}
function corner(i,j){
  const k=1/Math.sqrt(4+i*i+j*j)
  return [2*k,i*k,j*k]
}
for(let i=0;i<2;i++){
  const p=corner(i,0),q=corner(i+1,0)
  mirrors([p[0]+q[0],p[1]+q[1],0],p)
  for(let j=0;j<2;j++){
    // Use the outward diagonal of each projected quadrilateral. The
    // reflection swapping the two minor axes supplies its other triangle.
    const a=corner(i,j),b=corner(i+1,j),c=corner(i+1,j+1)
    const [u,v,w]=b.map((s,k)=>s-a[k]),[x,y,z]=c.map((s,k)=>s-a[k])
    mirrors([v*z-w*y,w*x-u*z,u*y-v*x],a)
  }
}

// Three expands each 5 × 5 face to (a,b,d), (b,c,d). In the two
// same-sign corner patches the convex diagonal is a–c instead of b–d.
// Keep winding and all existing vertex attributes, including UV seams.
export function roundedBoxIndices(){
  const indices=[]
  for(let face=0;face<6;face++)for(let row=0;row<5;row++)for(let col=0;col<5;col++){
    const i=indices.length
    if((col-2)*(row-2)>0)indices.push(i,i+1,i+4,i,i+4,i+5)
    else indices.push(i,i+1,i+2,i+3,i+4,i+5)
  }
  return indices
}

// One convex sector per pair of neighbouring 9-sided tube sections. The
// chord projection brings both ends into the same cross-section, so all
// nine side planes pass through the actual four rendered vertices.
const sectors=Array.from({length:32},(_,i)=>{
  const angle=2*i*PI/32,mid=angle+PI/32
  return {x:cos(mid)/cos(PI/32),y:sin(mid)/cos(PI/32),u:sin(angle),v:-cos(angle)}
})
const tube=Array.from({length:9},(_,i)=>[cos((2*i+1)*PI/9),sin((2*i+1)*PI/9)])

export function hulls(o){
  const plane=planeTransform(o)
  if(o.type==='ring'){
    return sectors.map(({x,y,u,v},i)=>{
      const next=sectors[(i+1)%32]
      const piece=[plane(u,v,0,0),plane(-next.u,-next.v,0,0)]
      for(const [c,s] of tube)piece.push(plane(c*x,c*y,s,c*o.r+o.t*cos(PI/9)))
      return piece
    })
  }
  if(o.type==='ball'){
    return [sphere.map(([x,y,z,d])=>plane(x/o.w,y/o.h,z/o.d,d))]
  }
  if(o.type==='cyl'){
    const n=Math.floor(o.n),apothem=cos(PI/n)
    const slope=(o.rb-o.rt)*apothem/o.h,d=(o.rb+o.rt)*apothem/2
    const piece=[plane(0,1,0,o.h/2),plane(0,-1,0,o.h/2)]
    for(let i=0;i<n;i++){
      const angle=(2*i+1)*PI/n
      piece.push(plane(sin(angle),slope,cos(angle),d))
    }
    return [piece]
  }
  if(o.type==='box'||o.type==='label'){
    const depth=o.type==='label'?.001:o.d
    const piece=[]
    for(const s of [-1,1])piece.push(plane(s,0,0,o.w/2),plane(0,s,0,o.h/2),plane(0,0,s,depth/2))
    if(o.r){
      const r=o.roundRadius??Math.min(.32,o.r/Math.min(o.w,o.h,o.d))
      for(const [x,y,z,inner,outer] of bevels){
        piece.push(plane(x/o.w,y/o.h,z/o.d,(.5-r)*inner+r*outer))
      }
    }
    return [piece]
  }
  throw new RangeError('Unknown room geometry '+o.type)
}
