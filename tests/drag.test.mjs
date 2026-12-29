import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Game,HIDE_MS} from '../public/engine.mjs'
import {View} from '../public/render.mjs'
import {detailBoxes} from '../public/surfaces.mjs'
import {fits,headCenter,placement,size,supportFace,sceneRay} from '../public/space.mjs'
import {shapes} from '../public/world.mjs'
import {encodeStroke} from '../public/paint.mjs'

// Use the real hider meshes, camera, ray casts, HUD handlers and server
// placement checks. The DOM and GPU draw call have stand-ins for Node.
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
    draw(state,focus,...args){
      // Other players' meshes play no part in a local placement ray.
      const players=state.players.filter(p=>p.id===focus)
      View.prototype.draw.call(this,{...state,players},focus,...args)
    },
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
    const actor=view.actors.get(id)
    const head=new T.Vector3().copy(headCenter({...match.me,...actor.pos,bodyYaw:actor.model.rotation.y})).project(view.camera)
    pointer('pointerdown',(1+head.x)*innerWidth/2,(1-head.y)*innerHeight/2,options)
    assert.ok(match.drag.place)
  }
  const at=(x,y)=>{
    const {eye,dir}=view.selectRay(x/innerWidth,y/innerHeight)
    return placement(game.map,match.me,eye,dir,match.flight?.yaw??match.yaw)
  }
  const hunt=()=>{
    game.tick(HIDE_MS)
    match.receive(game.snapshot(id,HIDE_MS))
    assert.equal(match.state.phase,'hunt')
    assert.equal(match.canPlace,true)
    assert.equal(node('place').hidden,false)
  }
  const pressR=()=>{
    for(const event of ['keydown','keyup'])window.dispatchEvent(Object.assign(new Event(event),{code:'KeyR'}))
  }
  const accept=expected=>{
    const msg=places().at(-1)
    assert.equal(msg.round,game.round)
    assert.equal(game.command(id,msg,game.at),'')
    const player=game.players.get(id)
    for(const key of ['x','y','z','pin','bodyYaw'])assert.equal(player[key],expected[key])
    assert.ok(fits(game.boxes,player.x,player.y,player.z,size(player)))
    assert.equal(supportFace(game.boxes,player)?.pin,expected.pin)
    match.receive(game.snapshot(id,game.at))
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
    assert.equal(msg.round,game.round)
    assert.ok(Object.keys(msg).every(k=>['dir','eye','round','type','yaw'].includes(k)))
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
    assert.match(notices.at(-1),/已贴合/)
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

  await t.test('360° orbit keeps the miniature still, respects walls and leaves a draggable close view',()=>{
    begin()
    hunt()
    const mount={type:'place',eye:{x:0,y:3.6,z:4.5},dir:{x:0,y:0,z:1},yaw:.73}
    assert.equal(game.command(id,mount,game.at),'')
    match.receive(game.snapshot(id,game.at))
    match.pitch=0
    match.yaw=Math.PI
    match.frame(35)
    const {model,shadow}=view.actors.get(id)
    assert.equal(model.visible,true)
    assert.ok(Math.abs(shadow.position.z-7.999)<1e-6)
    const location=model.position.clone(),initial=view.camera.position.clone()
    const handle=node('nearGrab')
    handle.getBoundingClientRect=()=>({left:445,right:555,top:398,bottom:442})
    let time=35
    for(const touch of [false,true]){
      for(let i=1;i<=24;i++){
        const x=Math.PI*2/24/(touch?.0062:.004)
        pointer('pointerdown',130,270,{touch})
        pointer('pointermove',130+x,270,{touch})
        pointer('pointerup',130+x,270,{touch})
        match.frame(time+=20)
        const direction=view.camera.getWorldDirection(new T.Vector3()),theta=Math.PI-i*Math.PI*2/24
        assert.ok(direction.distanceTo(new T.Vector3(-Math.sin(theta),0,-Math.cos(theta)))<1e-6)
        assert.ok(view.camera.position.z<8)
        assert.ok(model.position.equals(location))
        assert.equal(model.rotation.y,mount.yaw)
        if(i===12){
          assert.equal(model.visible,false)
          assert.equal(handle.hidden,false)
          assert.equal(view.grabs(id,500,420,touch),true)
          assert.equal(view.grabs(id,445,380,touch),false)
        }
      }
      assert.ok(initial.distanceTo(view.camera.position)<1e-6)
      assert.equal(model.visible,true)
      assert.equal(handle.hidden,true)
    }
    assert.equal(places().length,0)
    for(const sign of [1,-1]){
      match.rotate(0,-sign*1000)
      match.frame(time+=20)
      assert.ok(Math.abs(view.camera.getWorldDirection(new T.Vector3()).y-sign)<1e-6)
    }
    match.pitch=match.yaw=0
    match.frame(time+=20)
    pointer('pointerdown',500,420,{touch:true})
    pointer('pointermove',700,530,{touch:true})
    const expected=match.flight.at
    assert.ok(expected)
    assert.equal(view.ghost.rotation.y,expected.bodyYaw)
    pointer('pointerup',700,530,{touch:true})
    accept(expected)
  })

  await t.test('the moving placement camera clears the rug edge even when sliding parallel to its top',()=>{
    begin()
    pressR()
    const f=match.flight
    f.eye={x:0,y:.0502,z:4.5}
    for(let i=0;i<10;i++)f.move(0,1,0,.22/3.1)
    const dir={x:0,y:Math.sin(f.pitch),z:-Math.cos(f.pitch)}
    assert.ok(sceneRay(f.boxes,f.eye,dir)>view.camera.near)
    assert.ok(placement(f.map,match.me,f.eye,dir,0))
    const z=f.eye.z
    f.move(0,0,1,.1)
    f.move(0,1,0,.1)
    assert.ok(f.eye.z<z)
    match.cancelTool()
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
      // The table has rounded edges. A drag toward its centre can rise a
      // few millimetres while remaining on the very same rendered mesh.
      const preview={...match.me,...match.flight.at}
      assert.equal(preview.pin,'y+')
      assert.equal(supportFace(game.boxes,preview)?.box?.object,
        supportFace(game.boxes,match.me)?.box?.object)
      pointer('pointerup',650,420)
      assert.equal(game.command(id,places().at(-1),0),'')
      const p=game.players.get(id)
      assert.equal(p.pin,'y+')
      assert.ok(fits(game.boxes,p.x,p.y,p.z,size(p)))
      assert.equal(supportFace(game.boxes,p)?.pin,p.pin)
    }
    assert.equal(places().length,shapes.length+1)
    begin()
    match.yaw=Math.PI
    match.pitch=0
    match.frame(30)
    grab()
    pointer('pointermove',750,175)
    const expected=match.flight.at
    assert.equal(expected.pin,'z-')
    pointer('pointerup',750,175)
    accept(expected)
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
    let blocked
    for(let y=30;!blocked&&y<innerHeight;y+=30){
      for(let x=25;x<innerWidth;x+=25)if(!at(x,y)){blocked=[x,y];break}
    }
    assert.ok(blocked,'a visible but obstructed surface')
    grab()
    pointer('pointermove',650,430)
    const ghost=view.ghost
    pointer('pointermove',...blocked)
    assert.equal(match.flight.ray,null)
    assert.equal(ghost.visible,false)
    assert.ok(node('placeHint').classList.contains('invalid'))
    assert.ok(view.mark.children.every(line=>line.visible))
    pointer('pointermove',700,440)
    assert.equal(view.ghost,ghost)
    assert.equal(ghost.visible,true)
    pointer('pointerup',...blocked)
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
      ()=>{hunt();match.deadline=performance.now()-1},
      ()=>match.receive({...game.snapshot(id,0),round:game.round+1}),
      ()=>match.receive({...game.snapshot(id,0),phase:'lobby'})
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

  await t.test('an active drag survives a delayed hunt snapshot, and hiders can move again under pursuit',()=>{
    begin()
    grab()
    pointer('pointermove',640,440)
    const flight=match.flight,ghost=view.ghost
    match.deadline=performance.now()-1
    match.frame(21)
    pointer('pointermove',710,470)
    assert.equal(match.flight,flight)
    hunt()
    match.frame(42)
    assert.equal(match.flight,flight)
    assert.equal(view.ghost,ghost)
    assert.equal(places().length,0)
    const first=flight.at
    pointer('pointerup',710,470)
    assert.equal(places().length,1)
    accept(first)
    assert.equal(match.flight,null)
    match.frame(64)
    grab({touch:true})
    pointer('pointermove',390,490,{touch:true})
    const second=match.flight.at
    pointer('pointerup',390,490,{touch:true})
    assert.equal(places().length,2)
    accept(second)
    assert.notEqual(first.x,second.x)
    assert.equal(locks,0)
  })

  await t.test('free-camera drags and unconfirmed selections survive the start of the hunt',()=>{
    for(const drag of [true,false]){
      begin()
      pressR()
      const flight=match.flight
      assert.ok(flight&&!flight.direct)
      pointer('pointerdown',620,610)
      if(drag)pointer('pointermove',680,610)
      else pointer('pointerup',620,610)
      const selected=flight.at
      assert.ok(selected)
      hunt()
      assert.equal(match.flight,flight)
      assert.deepEqual(match.flight.at,selected)
      assert.equal(places().length,0)
      if(drag)pointer('pointerup',680,610)
      else match.action('confirmPlace')
      assert.equal(places().length,1)
      accept(selected)
      pressR()
      assert.ok(match.flight&&!match.flight.direct)
      match.action('cancelPlace')
      assert.equal(match.flight,null)
    }
  })

  await t.test('releasing before the first hunt snapshot still sends the original round and commits once',()=>{
    begin()
    grab()
    pointer('pointermove',600,455)
    const preview=match.flight.at
    game.tick(HIDE_MS)
    match.deadline=performance.now()-1
    pointer('pointerup',600,455)
    assert.equal(places().length,1)
    assert.equal(match.state.phase,'hide')
    accept(preview)
    assert.equal(match.state.phase,'hunt')
    assert.equal(match.placedAt,null)
    assert.ok(notices.some(text=>text.includes('已贴合')))
    assert.match(node('hints').innerHTML,/拖动自己/)
    assert.equal(node('place').hidden,false)
  })

  await t.test('a living hider can move after a hit, but losing the round or focus closes placement',()=>{
    for(const event of ['death','end','lobby','blur','hidden','deadline','hunter']){
      begin()
      hunt()
      match.action('place')
      pointer('pointerdown',540,600)
      pointer('pointermove',660,620)
      const room=game.snapshot(id,HIDE_MS)
      const me=room.players.find(p=>p.id===id)
      me.hp=1
      match.receive(room)
      assert.ok(match.flight?.ray)
      if(event==='death')match.receive({...room,players:room.players.map(p=>p.id===id?{...p,hp:0}:p)})
      if(event==='end')match.finish({...room,phase:'end'})
      if(event==='lobby')match.stop()
      if(event==='blur')window.dispatchEvent(new Event('blur'))
      if(event==='hidden'){
        document.hidden=true
        document.dispatchEvent(new Event('visibilitychange'))
        document.hidden=false
      }
      if(event==='deadline'){match.deadline=performance.now()-1;match.frame(30)}
      if(event==='hunter')match.receive(game.snapshot(game.humans.find(p=>p.role==='hunter').id,HIDE_MS))
      pointer('pointerup',660,620)
      match.action('confirmPlace')
      assert.equal(match.flight,null,event)
      assert.equal(match.drag,null,event)
      assert.equal(view.ghost,null,event)
      assert.equal(places().length,0,event)
      if(event!=='blur'&&event!=='hidden'){
        pressR()
        assert.equal(match.flight,null,event)
        assert.equal(match.canPlace,false,event)
        if(event!=='lobby')assert.equal(node('place').hidden,true,event)
      }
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
