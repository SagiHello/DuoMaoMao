import test from 'node:test'
import assert from 'node:assert/strict'
import {CylinderGeometry,SphereGeometry,TorusGeometry,Euler,Ray,Triangle,Vector3} from 'three'
import {world,standing,shapes} from '../public/world.mjs'
import {placement,changePose,fits,size,supportFace} from '../public/space.mjs'
import {detailBoxes} from '../public/surfaces.mjs'

// Rebuild the triangles visible in render.mjs, independently of collision
// proxies. In particular a 16-by-12 ball is visibly different from a sphere
// at the scale of a miniature's hands.
function surface(map,type,x,z){
  const o=world(map).objects.find(o=>o.type===type&&Math.abs(o.x-x)<1e-6&&Math.abs(o.z-z)<1e-6)
  assert.ok(o)
  const mesh=type==='cyl'?new CylinderGeometry(o.rt,o.rb,o.h,o.n)
    :type==='ball'?new SphereGeometry(.5,16,12).scale(o.w,o.h,o.d)
    :new TorusGeometry(o.r,o.t,9,32)
  const rotation=new Euler(o.rx||0,o.ry||0,o.rz||0,'YXZ')
  const vertex=i=>new Vector3().fromBufferAttribute(mesh.attributes.position,mesh.index.getX(i))
    .applyEuler(rotation).add(o)
  const faces=[]
  for(let i=0;i<mesh.index.count;i+=3)faces.push(new Triangle(vertex(i),vertex(i+1),vertex(i+2)))
  mesh.dispose()
  return {map,o,faces}
}

// The closest pair on a segment and triangle is an intersection, a segment
// endpoint and the face, or the segment and an edge. Check the whole axis:
// an elbow or a torso can touch partway along a bone.
function clearance(faces,a,b,r){
  const lengthSq=a.distanceToSquared(b),q=new Vector3()
  const axis=new Ray(a,b.clone().sub(a).normalize())
  const probe=new Ray(a,new Vector3(.317,.743,.589).normalize())
  let nearest=Infinity,inside=false,best=Infinity
  for(const face of faces){
    const {a:u,b:v,c:w}=face
    // Catch a capsule wholly inside the solid as well as one crossing it.
    if(probe.intersectTriangle(u,v,w,false,q)&&q.distanceToSquared(a)<nearest){
      nearest=q.distanceToSquared(a)
      inside=face.getNormal(q).dot(probe.direction)>0
    }
    best=Math.min(best,face.closestPointToPoint(a,q).distanceToSquared(a))
    if(!lengthSq)continue
    if(axis.intersectTriangle(u,v,w,false,q)&&q.distanceToSquared(a)<=lengthSq)return -r
    best=Math.min(best,face.closestPointToPoint(b,q).distanceToSquared(b))
    for(const [from,to] of [[u,v],[v,w],[w,u]]){
      const d=axis.distanceSqToSegment(from,to,q)
      if(q.distanceToSquared(a)<=lengthSq)best=Math.min(best,d)
    }
  }
  return (inside?-1:1)*Math.sqrt(Math.max(0,best))-r
}

function checkContact(target,p){
  const pose=shapes[p.shape]||standing
  const turn=new Euler(0,p.bodyYaw??p.yaw,0)
  const point=v=>new Vector3(...v).applyEuler(turn).add(p)
  const gaps=pose.parts.map(({a,b,r})=>clearance(target.faces,point(a),point(b),r))
  const gap=Math.min(...gaps)
  // At least one capsule touches and none penetrate, within one millimetre.
  assert.ok(Math.abs(gap)<=.001,
    pose.name+' capsule '+gaps.indexOf(gap)+' to '+target.o.type+': '+(gap*1000).toFixed(3)+' mm (negative means penetration)')
}

function place(target,dx,dy,shape=-1,yaw=0){
  const {o,map,faces}=target
  const eye=new Vector3(o.x+dx,o.y+dy,o.z+.6),dir=new Vector3(0,0,-1)
  const ray=new Ray(eye,dir)
  assert.ok(faces.some(({a,b,c})=>ray.intersectTriangle(a,b,c,true,new Vector3())),
    'the test ray must actually hit the rendered prop')
  const p={role:'hider',shape,yaw}
  const at=placement(map,p,eye,dir,yaw)
  assert.ok(at,'there is room on the exposed face of the '+o.type)
  return {...p,...at}
}

const cup=surface('home','cyl',-1.279,.526)
const ball=surface('gallery','ball',7.67,1.57)
const ring=surface('gallery','ring',-2.47,-4.56)

for(const dx of [0,-.09,.09]){
  test('curved contact: tapered cup at horizontal offset '+dx+' m',()=>{
    checkContact(cup,place(cup,dx,0))
  })
}

test('curved contact: changing pose on the cup keeps the new limbs against its wall',()=>{
  const p=place(cup,-.06,0,-1,.63)
  for(const shape of [3,1]){
    const next=changePose(detailBoxes(cup.map),p,shapes[shape])
    assert.ok(next,'the cup has room for '+shapes[shape].name)
    Object.assign(p,next,{shape})
    checkContact(cup,p)
  }
})

test('curved contact: an off-centre pose touches the gallery ball',()=>{
  checkContact(ball,place(ball,.09,.055,2,-.54))
})

test('curved contact: an exposed outer arc of the rotated blue ring supports the figure',()=>{
  checkContact(ring,place(ring,-.455,.085))
})

test('folding onto an exact edge keeps the selected supporting facet at a tie',()=>{
  // These rays landed on seams between two bevels or two sphere facets.
  for(const [map,shape,next,yaw,origin,direction] of [
    ['gallery',0,4,6.27365835,[-1.08976175,2.94251883,-2.14594825],[-.05300432,-.83094251,.55382766]],
    ['studio',-1,5,2.38366832,[.6882455,2.03215203,5.76020112],[-.92665239,-.28617698,.24375826]],
    ['studio',6,2,2.44466702,[-3.48765176,4.58978235,5.94293109],[.10414516,-.98247256,-.15460094]],
    ['studio',0,6,5.31848865,[8.42341154,1.07022417,5.10026987],[-.004839,.16067927,-.98699481]]
  ]){
    const p={role:'hider',shape,yaw},boxes=detailBoxes(map)
    const mounted=placement(map,p,new Vector3(...origin),new Vector3(...direction).normalize())
    assert.ok(mounted)
    Object.assign(p,mounted)
    const folded=changePose(boxes,p,shapes[next])
    assert.ok(folded)
    Object.assign(p,folded,{shape:next})
    assert.equal(supportFace(boxes,p)?.pin,p.pin)
    assert.ok(fits(boxes,p.x,p.y,p.z,size(p)))
    assert.equal(supportFace(boxes,{...p,x:p.x+.001*p.normal.x,y:p.y+.001*p.normal.y,z:p.z+.001*p.normal.z}),null)
  }
})
