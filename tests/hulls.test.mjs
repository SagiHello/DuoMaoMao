import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,CylinderGeometry,Object3D,SphereGeometry,TorusGeometry,Triangle,Vector3} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {hulls,roundedBoxIndices} from '../public/hulls.mjs'
import {maps,world} from '../public/world.mjs'

const eps=5e-7
const centre={x:-2.37,y:1.36,z:.83,rx:.51,ry:-1.784,rz:.316}
const distance=(n,p)=>n.x*p.x+n.y*p.y+n.z*p.z-n.d
const inside=(piece,p)=>piece.every(n=>distance(n,p)<=eps)

function frame(o){
  const object=new Object3D()
  object.position.set(o.x,o.y,o.z)
  object.rotation.set(o.rx||0,o.ry||0,o.rz||0,'YXZ')
  return object
}

// Build the same native Three primitives and instance transforms as buildRoom,
// independently of the half-space formulas. No WebGL context is needed.
function mesh(o){
  const object=frame(o)
  let g
  if(o.type==='ring'){
    g=new TorusGeometry(1,o.t/o.r,9,32)
    object.scale.setScalar(o.r)
  }else if(o.type==='cyl'){
    const r=Math.max(o.rt,o.rb)
    g=new CylinderGeometry(o.rt/r,o.rb/r,1,o.n)
    object.scale.set(r,o.h,r)
  }else{
    object.scale.set(o.w,o.h,o.d)
    if(o.type==='ball')g=new SphereGeometry(.5,16,12)
    else if(o.r){
      const r=o.roundRadius??Math.min(.32,o.r/Math.min(o.w,o.h,o.d))
      g=new RoundedBoxGeometry(1,1,1,2,r)
      assert.equal(g.index,null)
      const indices=roundedBoxIndices()
      assert.equal(indices.length,g.attributes.position.count)
      g.setIndex(indices)
    }else g=new BoxGeometry()
  }
  object.updateMatrix()
  return g.applyMatrix4(object.matrix)
}

function compare(o){
  const pieces=hulls(o),g=mesh(o)
  const {index,attributes:{position}}=g
  const point=i=>new Vector3().fromBufferAttribute(position,index.getX(i))
  let error=-Infinity,faces=0
  const matched=new Set()
  for(const piece of pieces)for(const {x,y,z,d} of piece){
    assert.ok(Number.isFinite(d)&&Math.abs(Math.hypot(x,y,z)-1)<2e-12)
  }
  for(let i=0;i<index.count;i+=3){
    const piece=pieces[o.type==='ring'?Math.floor(i/6)%32:0]
    const a=point(i),b=point(i+1),c=point(i+2)
    const normal=Triangle.getNormal(a,b,c,new Vector3())
    // A cone tip can collapse one of the two side triangles to a segment.
    if(!normal.lengthSq()&&o.type==='cyl'&&(!o.rt||!o.rb))continue
    assert.ok(normal.lengthSq()>.99,'no collapsed triangles')
    let supported=false
    for(const plane of piece){
      const x=distance(plane,a),y=distance(plane,b),z=distance(plane,c)
      error=Math.max(error,x,y,z)
      if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>eps)continue
      if(normal.dot(plane)<.9999)continue
      supported=true
      matched.add(plane)
    }
    assert.ok(supported,o.type+' triangle '+i/3+' needs a coincident outward plane')
    faces++
  }
  assert.ok(error<=eps,o.type+' mesh extends through a plane by '+error)
  if(o.type==='box'&&o.r){
    assert.equal(faces,300)
    assert.equal(matched.size,246,'all flat faces, rounded edges and corner patches')
  }
  g.dispose()
  return pieces
}

test('tilted boxes, ellipsoids and both orientations of tapered caps match Three triangles',()=>{
  assert.equal(compare({...centre,type:'box',w:.07,h:2.24,d:.45})[0].length,6)
  assert.equal(compare({...centre,type:'ball',w:.11,h:1.2,d:.35})[0].length,16*12)
  for(const [n,rt,rb] of [[3,0,.54],[6,.78,0],[7,.22,.56],[24,.185,.153],[48,.71,.71]]){
    const [piece]=compare({...centre,type:'cyl',rt,rb,h:.387,n})
    assert.equal(piece.length,n+2)
  }
})

test('rounded-box diagonals preserve winding, every triangle, and the shared instance radius',()=>{
  const o={...centre,type:'box',w:2.813,h:.721,d:5.466,r:.205}
  compare(o)
  compare({...o,roundRadius:.25688073394495414})
  compare({...o,w:.075,h:.12,d:.19,r:.06})
  const indices=roundedBoxIndices()
  for(let base=0;base<900;base+=6){
    const quad=indices.slice(base,base+6)
    assert.ok(quad.every(i=>i>=base&&i<base+6),'no triangle may cross a UV patch')
    // The non-indexed geometry contains (a,b,d),(b,c,d).
    const corners=quad.map(i=>[0,1,3,1,2,3][i-base])
    assert.equal(new Set(corners).size,4)
    assert.equal(new Set(corners.slice(0,3)).size,3)
    assert.equal(new Set(corners.slice(3)).size,3)
  }
})

test('a tilted ring keeps an open bore and every sector meets both neighbours',()=>{
  const o={...centre,type:'ring',r:.51,t:.085}
  const pieces=compare(o),object=frame(o)
  object.updateMatrix()
  assert.equal(pieces.length,32)
  for(let i=0;i<32;i++){
    const angle=i*Math.PI/16
    const local=(r,z=0)=>new Vector3(r*Math.cos(angle),r*Math.sin(angle),z).applyMatrix4(object.matrix)
    assert.equal(pieces[i].length,11)
    assert.ok(inside(pieces[i],local(o.r)))
    assert.ok(inside(pieces[(i+31)%32],local(o.r)))
    for(const p of [local(0,i*.01-.15),local(o.r-o.t-.001),local(o.r+o.t+.001)]){
      assert.ok(pieces.every(piece=>!inside(piece,p)))
    }
  }
})

test('labels retain their rendered bounds and a one-millimetre total thickness',()=>{
  const o={...centre,type:'label',rx:0,rz:0,w:.89,h:.56}
  const [piece]=hulls(o),object=frame(o)
  object.updateMatrix()
  const local=(x,y,z)=>new Vector3(x,y,z).applyMatrix4(object.matrix)
  for(const s of [-1,1]){
    assert.ok(inside(piece,local(s*o.w/2,s*o.h/2,s*.0005)))
    assert.ok(!inside(piece,local(0,0,s*.000501)))
    assert.ok(!inside(piece,local(s*(o.w/2+.0001),0,0)))
  }
})

test('sample each room batch and check the home teacup rim and sides at sub-millimetre offsets',()=>{
  for(const name of Object.keys(maps)){
    const {objects}=world(name)
    for(const type of ['ball','cyl','ring','box']){
      const candidates=objects.filter(o=>o.type===type&&(type!=='box'||o.r))
      const sample=type==='box'
        ?candidates.find(o=>o.roundRadius!==Math.min(.32,o.r/Math.min(o.w,o.h,o.d)))
        :candidates.find(o=>o.rx||o.ry||o.rz)
      compare(sample||candidates[0])
    }
  }
  const cup=world('home').objects.find(o=>o.type==='cyl'&&o.x===-1.279&&o.z===.526&&o.rt!==o.rb)
  const [piece]=compare(cup)
  for(let i=0;i<cup.n;i++){
    const angle=(2*i+1)*Math.PI/cup.n
    for(const f of [0,.25,.5,.75,1]){
      const radius=(cup.rb+(cup.rt-cup.rb)*f)*Math.cos(Math.PI/cup.n)
      const point=r=>({x:cup.x+r*Math.sin(angle),y:cup.y+cup.h*(f-.5),z:cup.z+r*Math.cos(angle)})
      assert.ok(inside(piece,point(radius-.0001)))
      assert.ok(!inside(piece,point(radius+.0001)))
    }
  }
})
