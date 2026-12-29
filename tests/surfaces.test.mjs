import test from 'node:test'
import assert from 'node:assert/strict'
import {Euler, Vector3} from 'three'
import {maps, world, standing, shapes} from '../public/world.mjs'
import {detailBoxes} from '../public/surfaces.mjs'
import {nearby, fits, sceneRay, placement, lowFloor} from '../public/space.mjs'

const down={x:0,y:-1,z:0}
const hider={role:'hider',shape:-1}
const eps=1e-6

test('surface bounds cover rendered props, including rotated trim, curved objects and rings',()=>{
  const p=new Vector3()
  for(const map of Object.keys(maps)){
    const boxes=detailBoxes(map)
    assert.strictEqual(detailBoxes(map),boxes)
    for(const b of boxes){
      assert.ok(b.x0<b.x1 && b.y0<b.y1 && b.z0<b.z1)
      assert.ok(b.x0>=-10 && b.x1<=10 && b.y0>=0 && b.y1<=5 && b.z0>=-8 && b.z1<=8)
    }
    // Sample the rendered primitives using Three's own rotation math rather
    // than the collision builder's rotation. AABB corners may extend beyond
    // curved surfaces, but visible geometry must never lie outside all boxes.
    for(const o of world(map).objects){
      if(o.shell||o.type==='label')continue
      const rotation=new Euler(o.rx||0,o.ry||0,o.rz||0,'YXZ')
      function sample(x,y,z){
        p.set(x,y,z).applyEuler(rotation).add(o)
        if(Math.abs(p.x)>=10 || Math.abs(p.z)>=8 || p.y<=0 || p.y>=5)return
        if(!nearby(boxes,p.x,p.z).some(b=>p.x>=b.x0-eps&&p.x<=b.x1+eps&&
          p.y>=b.y0-eps&&p.y<=b.y1+eps&&p.z>=b.z0-eps&&p.z<=b.z1+eps))
          assert.fail(map+' '+o.type+' at '+p.toArray().join(','))
      }
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4, c=Math.cos(a),s=Math.sin(a)
        if(o.type==='box')sample(o.w*(i&1 ? .5:-.5),o.h*(i&2 ? .5:-.5),o.d*(i&4 ? .5:-.5))
        if(o.type==='ball'){
          sample(c*o.w/2,s*o.h/2,0)
          sample(0,s*o.h/2,c*o.d/2)
        }
        if(o.type==='cyl'){
          sample(c*o.rt,o.h/2,s*o.rt)
          sample(c*o.rb,-o.h/2,s*o.rb)
        }
        if(o.type==='ring'){
          sample(c*(o.r+o.t),s*(o.r+o.t),0)
          sample(c*o.r,s*o.r,o.t)
        }
      }
    }
  }
})

test('floors and small props support all poses, but reject embedding by even a millimetre',()=>{
  for(const [map,x,y,z,top] of [
    ['home',-2.684,.13,-.154,.05],     // rug
    ['home',6.38,.50,1.39,.12],        // interior shelf
    ['home',5.876,.74,1.52,.52],       // stack of books
    ['home',-1.279,1.7,.526,1.347],    // teacup
    ['garage',-3.481,.25,-.798,.025],  // under the car
    ['gallery',.48,.21,-6.18,.0025],   // under a bench
    ['studio',-5.113,.44,4.872,.003]   // through a stool's circular brace
  ]){
    const boxes=detailBoxes(map)
    const at=placement(map,hider,{x,y,z},down)
    assert.ok(at && at.pin==='y+'&&Math.abs(at.y-top)<eps,map+' '+x)
    for(const pose of [standing,...shapes]){
      assert.ok(fits(boxes,x,at.y,z,pose))
      assert.ok(!fits(boxes,x,at.y-.001,z,pose))
    }
  }
  for(const map of Object.keys(maps)){
    const boxes=detailBoxes(map)
    const y=lowFloor(boxes,0,4.5,standing)
    assert.ok(fits(boxes,0,y,4.5,standing))
    assert.ok(Math.abs(.5-sceneRay(boxes,{x:0,y:.5,z:4.5},down)-y)<eps)
  }
})

test('open ring sculptures retain a clear centre and block shots at their rims',()=>{
  for(const [map,x,y,z,r] of [['gallery',-2.47,2.26,-4.56,.419],['studio',5.13,3.028,-7.437,.26]]){
    const boxes=detailBoxes(map)
    const dir={x:0,y:0,z:-1}
    assert.ok(fits(boxes,x,y-standing.h/2,z,standing))
    assert.ok(sceneRay(boxes,{x,y,z:z+.35},dir)>.45)
    assert.ok(sceneRay(boxes,{x,y:y+r,z:z+.35},dir)<.35)
  }
})
