import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Game} from '../public/engine.mjs'
import {View} from '../public/render.mjs'
import {detailBoxes} from '../public/surfaces.mjs'
import {fits,headCenter,placement,size} from '../public/space.mjs'
import {shapes} from '../public/world.mjs'
import {encodeStroke} from '../public/paint.mjs'

// Keep the real meshes, camera, ray casts, HUD handlers and server placement
// checks. Only the DOM and GPU draw call need stand-ins for Node.
test('dragging the hider and choosing a hiding spot',async t=>{
  const elements=new Map()
  function node(id){
    if(!elements.has(id)){
      const classes=new Set()
      elements.set(id,Object.assign(new EventTarget(),{
        firstElementChild:{style:{}},lastElementChild:{},parentElement:{},
        style:{setProperty(){}},classList:{
          add:c=>classes.add(c),remove:(...cs)=>cs.forEach(c=>classes.delete(c)),
          contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)
        },
        setPointerCapture(){},focus(){},setAttribute(){},animate(){}
      }))
    }
    return elements.get(id)
  }
  const canvas=node('world')
  globalThis.document=Object.assign(new EventTarget(),{getElementById:node,querySelectorAll:()=>[],elementFromPoint:()=>canvas})
  globalThis.window=new EventTarget()
  globalThis.innerWidth=1000
  globalThis.innerHeight=700
  t.after(()=>{for(const k of ['document','window','innerWidth','innerHeight'])delete globalThis[k]})
  const {Match}=await import('../public/match.mjs')
  const commands=[],notices=[]
  const match=new Match(m=>commands.push(m),()=>{},text=>notices.push(text))
  const view=match.view=Object.assign(Object.create(View.prototype),{
    actors:new Map(),effects:[],firstGun:new T.Group(),focus:new T.Vector3(),camera:new T.PerspectiveCamera(64,innerWidth/innerHeight,.004,60),
    setup(map){this.clear();this.scene=new T.Scene();this.boxes=detailBoxes(map)},
    renderer:{render(scene,camera){scene.updateMatrixWorld();camera.updateMatrixWorld()}}
  })
  let locks=0,game,id
  canvas.requestPointerLock=()=>locks++
  const places=()=>commands.filter(m=>m.type==='place')
  function begin(){
    game=new Game('123456')
    game.join('a','A')
    game.join('b','B')
    game.start(0)
    id=game.humans.find(p=>p.role==='hider').id
    const room=game.snapshot(id,0)
    match.start(room)
    match.receive(room)
    match.frame(1)
    commands.length=notices.length=locks=0
  }
  const pointer=(type,x,y,{button=0,touch=false,pointerId=1,target=canvas}={})=>{
    target.dispatchEvent(Object.assign(new Event(type),{
      pointerId,clientX:x,clientY:y,pointerType:touch?'touch':'mouse',
      button,buttons:type==='pointerup'?0:button===2?2:1
    }))
  }
  const grab=(options={})=>{
    const head=new T.Vector3().copy(headCenter(match.me)).project(view.camera)
    pointer('pointerdown',(1+head.x)*innerWidth/2,(1-head.y)*innerHeight/2,options)
    assert.ok(match.drag.place)
  }
  const at=(x,y)=>{
    const {eye,dir}=view.selectRay(x/innerWidth,y/innerHeight)
    return placement(game.map,match.me,eye,dir)
  }

  await t.test('grabbing the visible figure holds the view steady and commits the last ray once',()=>{
    begin()
    const camera=view.camera.position.clone()
    grab()
    pointer('pointermove',620,400)
    const ghost=view.ghost
    assert.ok(ghost)
    assert.ok(match.flight.direct)
    assert.equal(places().length,0)
    match.frame(20)
    assert.deepEqual(view.camera.position,camera)
    assert.equal(view.actors.get(id).model.visible,false)
    assert.ok(view.mark.scale.x>0)
    assert.ok(node('placeConfirm').disabled)
    pointer('pointermove',730,430)
    assert.equal(view.ghost,ghost)
    const expected=at(800,490)
    pointer('pointerup',800,490)
    pointer('lostpointercapture',800,490)
    pointer('pointerup',800,490,{target:window})
    assert.equal(places().length,1)
    const [msg]=places()
    assert.deepEqual(Object.keys(msg).sort(),['dir','eye','type'])
    assert.equal(game.command(id,msg,0),'')
    const player=game.players.get(id)
    for(const key of ['x','y','z','pin'])assert.equal(player[key],expected[key])
    assert.ok(fits(game.boxes,player.x,player.y,player.z,size(player)))
    assert.equal(match.flight,null)
    assert.equal(view.ghost,null)
    assert.equal(view.mark,null)
    assert.equal(locks,0)
    assert.ok(!notices.length,'wait for server confirmation')
    match.receive(game.snapshot(id,0))
    assert.match(notices.at(-1),/已摆放/)
    match.frame(40)
    assert.equal(view.actors.get(id).model.visible,true)
  })

  await t.test('tapping yourself never locks the cursor, dragging the background still turns',()=>{
    begin()
    grab()
    pointer('pointerup',match.drag.x+1,match.drag.y)
    assert.equal(locks,0)
    assert.equal(places().length,0)
    pointer('pointerdown',120,400)
    pointer('pointermove',240,420)
    pointer('pointerup',240,420)
    assert.notEqual(match.yaw,0)
    assert.equal(locks,0)
    pointer('pointerdown',120,400)
    pointer('pointerup',120,400)
    assert.equal(locks,1)
    match.receive({...game.snapshot(id,0),phase:'hunt'})
    match.frame(30)
    const head=new T.Vector3().copy(headCenter({...match.me,yaw:match.yaw})).project(view.camera)
    const x=(head.x+1)*innerWidth/2,y=(1-head.y)*innerHeight/2
    pointer('pointerdown',x,y)
    pointer('pointerup',x,y)
    assert.equal(locks,1)
    assert.equal(places().length,0)
  })

  await t.test('all poses can be grabbed and moved along a tabletop, then attached to a wall',()=>{
    begin()
    const table={type:'place',eye:{x:-1.935,y:2.5,z:1.1},dir:{x:0,y:-1,z:0}}
    for(let shape=-1;shape<shapes.length;shape++){
      assert.equal(game.command(id,table,0),'')
      assert.equal(game.command(id,{type:'skin',shape},0),'')
      match.receive(game.snapshot(id,0))
      match.frame(100+shape*20)
      grab()
      pointer('pointermove',650,420)
      assert.equal(view.ghost.shape,shape)
      assert.equal(match.flight.at.y,match.me.y)
      pointer('pointerup',650,420)
      assert.equal(game.command(id,places().at(-1),0),'')
      const p=game.players.get(id)
      assert.equal(p.pin,'y+')
      assert.ok(fits(game.boxes,p.x,p.y,p.z,size(p)))
    }
    assert.equal(places().length,shapes.length+1)
    begin()
    match.yaw=Math.PI
    match.pitch=0
    match.frame(30)
    grab()
    pointer('pointerup',750,175)
    assert.equal(game.command(id,places()[0],0),'')
    const p=game.players.get(id)
    assert.equal(p.pin,'z-')
    assert.ok(Math.abs(p.z+size(p).d/2-8)<1e-6)
  })

  await t.test('the preview reuses its painted mesh until a change of pose arrives',()=>{
    begin()
    grab()
    pointer('pointermove',650,400)
    const first=view.ghost
    const room=game.snapshot(id,0)
    room.players.find(p=>p.id===id).paint=encodeStroke('#34cbad',2,[{part:0,u:21,v:68}])
    match.receive(room)
    const texture=first.userData.atlas.texture
    pointer('pointermove',625,435)
    assert.equal(view.ghost,first)
    assert.equal(view.ghost.userData.atlas.texture,texture)
    assert.equal(game.command(id,{type:'skin',shape:3},0),'')
    match.receive(game.snapshot(id,0))
    assert.notEqual(view.ghost,first)
    assert.equal(view.ghost.shape,3)
    assert.deepEqual(match.flight.at,at(625,435))
    pointer('pointerup',650,400)
    assert.equal(game.command(id,places()[0],0),'')
  })

  await t.test('a blocked ray clears the previous valid selection and keeps the mesh for a retry',()=>{
    begin()
    const blocked=[100,250,400,450,600].find(x=>!at(x,30))
    assert.ok(blocked)
    grab()
    pointer('pointermove',650,430)
    const ghost=view.ghost
    pointer('pointermove',blocked,30)
    assert.equal(match.flight.ray,null)
    assert.equal(ghost.visible,false)
    assert.ok(node('placeHint').classList.contains('invalid'))
    assert.ok(view.mark.children.every(line=>line.visible))
    pointer('pointermove',700,440)
    assert.equal(view.ghost,ghost)
    assert.equal(ghost.visible,true)
    pointer('pointerup',blocked,30)
    assert.equal(places().length,0)
    assert.equal(match.flight,null)
    assert.equal(view.mark,null)
  })

  await t.test('interruption, losing the pointer or crossing the viewport never commits',()=>{
    for(const abort of [
      ()=>pointer('pointercancel',600,400),()=>pointer('lostpointercapture',600,400),
      ()=>pointer('pointerleave',600,400),()=>pointer('pointermove',-5,400),
      ()=>pointer('pointerup',1000,400),()=>pointer('pointerup',600,400,{target:window}),
      ()=>window.dispatchEvent(new Event('blur')),()=>match.cancelTool(),
      ()=>{document.elementFromPoint=()=>node('pause')},
      ()=>{match.deadline=performance.now()-1},
      ()=>match.receive({...game.snapshot(id,0),phase:'hunt'})
    ]){
      begin()
      grab()
      pointer('pointermove',600,400)
      abort()
      pointer('pointerup',600,400)
      document.elementFromPoint=()=>canvas
      assert.equal(places().length,0)
      assert.equal(match.drag,null)
      assert.equal(match.flight,null)
      assert.equal(view.ghost,null)
      assert.equal(locks,0)
    }
  })

  await t.test('free camera supports right-drag, click then confirm and left-drag release',()=>{
    begin()
    match.action('place')
    const right={button:2}
    pointer('pointerdown',120,400,right)
    pointer('pointermove',170,300,right)
    pointer('pointerup',170,300,right)
    assert.notEqual(match.flight.yaw,0)
    assert.equal(match.flight.ray,null)
    pointer('pointerdown',600,600)
    pointer('pointerup',600,600)
    assert.equal(places().length,0)
    assert.ok(!node('placeConfirm').disabled)
    match.action('confirmPlace')
    assert.equal(places().length,1)
    match.action('place')
    match.flight.pitch=1.5
    pointer('pointerdown',300,350)
    pointer('pointermove',500,350)
    assert.equal(match.flight.at.pin,'y-')
    pointer('pointerup',500,350)
    assert.equal(places().length,2)
    assert.equal(game.command(id,places()[1],0),'')
    assert.equal(game.players.get(id).pin,'y-')
    assert.equal(locks,0)
  })

  await t.test('touch drag and two-finger turn remain independent of the joystick and lift',()=>{
    begin()
    const first={touch:true},second={touch:true,pointerId:2}
    grab(first)
    pointer('pointermove',650,400,first)
    pointer('pointerup',650,400,second)
    assert.ok(match.drag)
    pointer('pointerup',650,400,first)
    assert.equal(places().length,1)
    match.action('place')
    pointer('pointerdown',500,400,first)
    pointer('pointermove',550,440,first)
    pointer('pointerdown',600,400,second)
    pointer('pointermove',660,400,second)
    pointer('pointerup',550,440,first)
    pointer('pointerup',660,400,second)
    assert.notEqual(match.flight.yaw,0)
    assert.equal(match.flight.ray,null)
    assert.equal(places().length,1)
    const {y,z}=match.flight.eye
    const pad=node('pad')
    pad.getBoundingClientRect=()=>({left:0,top:540,width:100,height:100})
    pad.onpointerdown({pointerId:4,clientX:50,clientY:550})
    node('rise').onpointerdown({pointerId:3})
    pointer('pointerdown',500,400,first)
    pointer('pointermove',640,610,first)
    match.frame(50)
    assert.ok(match.flight.eye.y>y)
    assert.ok(match.flight.eye.z<z)
    assert.equal(match.flight.ray.eye.y,match.flight.eye.y)
    assert.equal(match.flight.ray.eye.z,match.flight.eye.z)
    pad.onlostpointercapture()
    node('rise').onlostpointercapture()
    pointer('pointerup',50,550,{target:window,touch:true,pointerId:4})
    assert.ok(match.drag)
    pointer('pointerup',640,610,first)
    assert.equal(places().length,2)
    assert.equal(locks,0)
  })
})
