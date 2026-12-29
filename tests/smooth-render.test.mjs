import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,PerspectiveCamera,Vector3} from 'three'
import {View} from '../public/render.mjs'
import {EPS,Y,Z,placement,supportFace,fits,size} from '../public/space.mjs'
import {detailBoxes} from '../public/surfaces.mjs'

function view(boxes=detailBoxes('home')){
  return Object.assign(Object.create(View.prototype),{
    boxes,actors:new Map(),scene:new Scene(),focus:new Vector3(),effects:[],
    camera:new PerspectiveCamera(64,1.6,.004,60),renderer:{render(){}}
  })
}
const base={id:'hider',role:'hider',hp:2,shape:-1,color:'#ffffff',yaw:0,bodyYaw:0,onGround:true}
const forward={x:0,y:0,z:1},up={x:0,y:1,z:0}
const draw=(v,p)=>v.updateActor(p,1/60,0,false,undefined,true)
const xyz=p=>[p.x,p.y,p.z]
function mount(eye,dir,fields={}){
  const player={...base,...fields}
  const at=placement('home',player,eye,dir,player.bodyYaw)
  assert.ok(at)
  return {...player,...at}
}

test('render: wall motion between cloud polls carries the model, camera and shadow together',t=>{
  const old=globalThis.window
  globalThis.window={DUO_PUBLIC:true}
  t.after(()=>{if(old===undefined)delete globalThis.window;else globalThis.window=old})
  const v=view()
  const p=mount({x:0,y:3.6,z:4.5},forward,{placementId:1})
  const state={code:'123456',id:'spectator',phase:'hunt',players:[p],shots:[]}
  const frame=()=>v.draw(state,p.id,Math.PI,-.36,1/60,0)
  frame()
  const {pos,model,shadow}=v.actors.get(p.id)
  let last=pos.x
  for(let poll=1;poll<=5;poll++){
    p.x=.235*poll // 100 ms of standing movement per poll.
    for(let i=0;i<6;i++){
      frame()
      assert.ok(pos.x>last&&pos.x<p.x,'advance every frame without snapping ahead')
      assert.ok(Math.abs(v.camera.position.x-pos.x)<EPS)
      assert.equal(shadow.position.x,pos.x)
      assert.deepEqual(model.position,pos)
      assert.equal(supportFace(v.boxes,{...p,...pos}).pin,p.pin)
      assert.ok(fits(v.boxes,pos.x,pos.y,pos.z,size(p)))
      last=pos.x
    }
  }
  for(let i=0;i<60;i++)frame()
  assert.deepEqual(pos.toArray(),xyz(p))
})

test('render: local climbing and ceiling slides keep body contact while looking around',()=>{
  const eye={x:0,y:3.6,z:4.5}
  for(const [dir,axis] of [[forward,'y'],[up,'z']]){
    const v=view(),p=mount(eye,dir,{shape:3,bodyYaw:.5,placementId:3})
    draw(v,p)
    const {model,shadow}=v.actors.get(p.id)
    const start=p[axis],offset=shadow.position[axis]-start
    p[axis]+=.065
    p.yaw=-2.1
    const pos=v.updateActor(p,1/60,0,false,p.yaw,true)
    assert.ok(pos[axis]>start&&pos[axis]<p[axis])
    assert.equal(model.rotation.y,p.bodyYaw)
    assert.ok(Math.abs(shadow.position[axis]-pos[axis]-offset)<EPS)
    assert.ok(supportFace(v.boxes,{...p,...pos}))
    assert.ok(fits(v.boxes,pos.x,pos.y,pos.z,size(p)))
  }
})

test('render: nearby drops, different poses, headings and faces arrive on the first frame',()=>{
  const v=view(),eye={x:0,y:Y-.1,z:4.5}
  const first=mount(eye,forward,{placementId:1})
  draw(v,first)
  const drop={...first,x:.04,placementId:2}
  const folded=mount({...eye,x:.08},forward,{shape:3,placementId:2})
  const turned=mount({...eye,x:.1},forward,{shape:3,bodyYaw:.4,placementId:2})
  const ceiling=mount({x:.13,y:4.5,z:Z-.18},up,{shape:3,bodyYaw:.4,placementId:2})
  for(const p of [drop,folded,turned,ceiling,{...ceiling,x:1.2}]){
    assert.deepEqual(draw(v,p).toArray(),xyz(p))
  }
})

test('render: older snapshots can slide along a single sloped facet but never bridge two facets of a cup',()=>{
  const v=view()
  const cup=dx=>mount({x:-1.279+dx,y:1.141,z:1.126},{x:0,y:0,z:-1},{bodyYaw:.3})
  const a=cup(-.022),b=cup(-.005),c=cup(.005)
  assert.equal(a.pin,c.pin)
  assert.deepEqual(a.normal,b.normal)
  assert.notDeepEqual(b.normal,c.normal)
  draw(v,a)
  for(let i=0;i<6;i++){
    const pos=draw(v,b)
    assert.ok(pos.x>a.x&&pos.x<b.x)
    assert.ok(supportFace(v.boxes,{...b,...pos}))
    assert.ok(fits(v.boxes,pos.x,pos.y,pos.z,size(b)))
  }
  assert.deepEqual(draw(v,c).toArray(),xyz(c))
})

test('render: avoid gaps, thin walls and switching feet on a narrow support',()=>{
  const slab=(x0,x1)=>({x0,x1,y0:0,y1:1,z0:-1,z1:1})
  const divider={...slab(-.002,.002),y0:1.01,y1:1.3}
  for(const [boxes,x] of [
    [[slab(-1,-.04),slab(.04,1)],.11],
    [[slab(-1,1),divider],.11],
    [[slab(-.004,.004)],.013]
  ]){
    const v=view(boxes),p={...base,x:-x,y:1,z:0,pin:'y+'}
    const safe=x=>supportFace(boxes,{...p,x})&&fits(boxes,x,p.y,p.z,size(p))
    assert.ok(safe(-x)&&safe(x))
    assert.ok(!safe(0),'intermediate position would float or pass through a wall')
    draw(v,p)
    p.x=x
    assert.deepEqual(draw(v,p).toArray(),xyz(p))
  }
})

test('render: a detached hider keeps still limbs in tight gaps and strides again on exit',()=>{
  const v=view([]),p={...base,x:0,y:1,z:0,moving:true,tight:true}
  for(const grounded of [true,false]){
    p.onGround=grounded
    draw(v,p)
    const {limbs}=v.actors.get(p.id).model.userData
    assert.ok(limbs.length&&limbs.every(({pivot})=>pivot.rotation.x===0))
  }
  p.onGround=true
  delete p.tight
  draw(v,p)
  assert.ok(v.actors.get(p.id).model.userData.limbs.every(({pivot})=>pivot.rotation.x!==0))
})

test('render: reuse the placement ray distance and painted preview across valid and blocked locations',()=>{
  const v=view(),p={...base,paint:'24bdda2CBAIgR'}
  const ray={eye:{x:0,y:3.6,z:4.5},dir:forward},trace={}
  const at=placement('home',p,ray.eye,ray.dir,0,trace)
  assert.ok(at&&Number.isFinite(trace.distance))
  Object.defineProperty(v,'boxes',{get(){assert.fail('a second placement ray was cast')}})
  v.preview(at,p,ray,trace.distance)
  const {ghost,mark}=v
  const texture=ghost.userData.atlas.texture,version=texture.version
  assert.equal(mark.position.z,Z)
  assert.deepEqual(ghost.position.toArray(),xyz(at))
  v.preview(null,p,ray,0)
  assert.equal(mark.position.z,ray.eye.z+.02)
  assert.equal(ghost.visible,false)
  v.preview(at,p,ray,trace.distance)
  assert.strictEqual(v.ghost,ghost)
  assert.equal(ghost.visible,true)
  assert.equal(texture.version,version)
  v.preview()
  assert.equal(v.scene.children.length,0)
})
