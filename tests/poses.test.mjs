import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Group,Scene,Vector3} from 'three'
import {standing,shapes} from '../public/world.mjs'
import {miniature,View} from '../public/render.mjs'

const poses=[standing,...shapes]
const length=({a,b})=>Math.hypot(...a.map((v,i)=>v-b[i]))

test('all eight folds preserve the stick figure and fit the same bounds used for placement',()=>{
  assert.equal(shapes.length,8)
  assert.equal(new Set(poses.map(p=>p.name)).size,9)
  assert.ok(Math.abs(standing.h-.16)<1e-6)
  for(const pose of poses){
    assert.equal(pose.w,pose.d)
    assert.equal(pose.parts.length,13)
    assert.equal(length(pose.parts[0]),0,'round head')
    let bottom=Infinity,top=0
    for(const [i,bone] of pose.parts.entries()){
      assert.equal(bone.r,standing.parts[i].r)
      assert.ok(Math.abs(length(bone)-length(standing.parts[i]))<.005,pose.name+' segment '+i)
      for(const [x,y,z] of [bone.a,bone.b]){
        bottom=Math.min(bottom,y-bone.r)
        top=Math.max(top,y+bone.r)
        assert.ok(Math.hypot(x,z)+bone.r<=pose.w/2+1e-8,'all headings fit')
      }
    }
    assert.ok(Math.abs(bottom)<1e-8)
    assert.equal(top,pose.h)
  }
})

test('white preview and colourable 3D figures use independent resources and the real pose dimensions',()=>{
  for(const [i,pose] of poses.entries()){
    const preview=miniature(i-1),actor=miniature(i-1,'#fc0664')
    assert.ok(preview instanceof Group)
    assert.equal(preview.children.length,i===0?5:1)
    for(const [k,part] of preview.children.entries()){
      assert.equal(part.material.color.getHexString(),'ffffff')
      assert.equal(actor.children[k].material.color.getHexString(),'fc0664')
      assert.notEqual(part.geometry,actor.children[k].geometry)
      assert.notEqual(part.material,actor.children[k].material)
    }
    const bounds=new Box3().setFromObject(actor,true)
    assert.ok(Math.abs(bounds.min.y)<.0003)
    assert.ok(Math.abs(bounds.max.y-pose.h)<.0003)
  }
})

test('walking and jump cycle stays inside the miniature envelope, then snaps to the support face',()=>{
  const view={actors:new Map(),scene:new Scene()}
  const p={id:'me',role:'hider',shape:-1,yaw:0,x:0,y:0,z:0,moving:true,hp:2,onGround:true,color:'#ffffff'}
  const draw=()=>View.prototype.updateActor.call(view,p,1/60,0,false)
  const point=new Vector3()
  for(let i=0;i<25;i++){
    p.yaw+=.23
    if(i===24)p.onGround=false
    draw()
    const {model}=view.actors.get('me')
    model.updateMatrixWorld()
    for(const mesh of model.children){
      const vertices=mesh.geometry.attributes.position
      for(let k=0;k<vertices.count;k++){
        point.fromBufferAttribute(vertices,k).applyMatrix4(mesh.matrixWorld)
        assert.ok(Math.hypot(point.x,point.z)<=standing.w/2+1e-6)
        assert.ok(point.y>=-1e-6&&point.y<=standing.h+1e-6)
      }
    }
  }
  assert.equal(view.actors.get('me').shadow.visible,false)
  Object.assign(p,{shape:3,pin:'x-',x:.8,y:2,z:1,moving:false})
  draw()
  const {model,shadow}=view.actors.get('me')
  assert.deepEqual(model.position.toArray(),[.8,2,1])
  assert.equal(shadow.visible,true)
  assert.ok(Math.abs(shadow.position.x-(p.x+shapes[3].w/2-.001))<1e-6)
  p.color='#fedcba'
  draw()
  assert.equal(model.children[0].material.color.getHexString(),'fedcba')
  p.pin='y-'
  draw()
  assert.ok(Math.abs(shadow.position.y-(p.y+shapes[3].h-.001))<1e-6)
})
