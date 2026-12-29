import test from 'node:test'
import assert from 'node:assert/strict'
import {Game,HIDE_MS,SHOT_MS,packGame,unpackGame,withEventSeed} from '../public/engine.mjs'
import {SPREAD,pellets,scatter} from '../public/shotgun.mjs'
import {bodyYaw,headCenter,playerRay,sceneRay,X,Y,Z} from '../public/space.mjs'
import {shapes,standing} from '../public/poses.mjs'
import {detailBoxes} from '../public/surfaces.mjs'
import {aim} from './aim.mjs'

function range(count){
  const game=new Game('426135')
  for(const id of ['hunter','partner',...Array.from({length:count},(_,i)=>String(i))]){
    game.join(id,id)
  }
  const [hunter,partner,...targets]=game.humans
  Object.assign(game,{phase:'hunt',deadline:10000,boxes:[],walk:[]})
  for(const p of [hunter,partner])Object.assign(p,{role:'hunter',x:0,z:4})
  for(const p of targets)Object.assign(p,{role:'hider',x:0,z:0})
  return {game,hunter,partner,targets}
}

test('one pull hits several visible miniatures, one HP each, even between pellets',()=>{
  const {game,hunter,partner,targets}=range(5)
  const [left,middle,right,outside,dead]=targets
  left.x=-.28;right.x=.30;outside.x=.68
  dead.x=.16;dead.hp=0
  const direction=aim(hunter,middle)
  const fire=now=>game.command(hunter.id,{...direction,hits:[outside.id],ranges:[10000]},now)
  game.command(left.id,direction,0)
  assert.equal(game.sequence,0)
  fire(0)
  assert.equal(game.sequence,1)
  assert.equal(game.shots.length,1)
  assert.equal(partner.hp,2)
  assert.deepEqual(targets.map(p=>p.hp),[1,1,1,2,0])
  const [shot]=game.shots
  assert.equal(shot.hit,middle.id)
  assert.deepEqual(shot.hits.toSorted(),[left.id,middle.id,right.id])
  assert.equal(shot.kills,0)
  assert.equal(shot.points.length,6)
  assert.ok(pellets(shot).every(d=>playerRay(left,shot,d)===Infinity),'coverage between pellets')
  assert.ok(JSON.stringify(shot).length<500)
  fire(SHOT_MS-1)
  assert.equal(game.sequence,1)
  assert.equal(left.hp,1)
  fire(SHOT_MS)
  assert.equal(game.sequence,2)
  assert.equal(game.shots[0].kills,3)
  assert.deepEqual(targets.map(p=>p.hp),[0,0,0,2,0])
  assert.equal(game.phase,'hunt')
})

test('all thirteen pellets can hit the same head without stacking damage',()=>{
  const {game,hunter,targets:[target]}=range(1)
  Object.assign(target,{y:1.339,z:hunter.z-.12,pin:'z+'})
  const msg=aim(hunter,target)
  game.command(hunter.id,msg,0)
  const [shot]=game.shots
  assert.equal(shot.ranges.length,13)
  assert.ok(shot.ranges.every(mm=>mm>0&&mm<120))
  assert.deepEqual(shot.hits,[target.id])
  assert.equal(target.hp,1)
  game.command(hunter.id,msg,SHOT_MS)
  assert.equal(target.hp,0)
  assert.equal(game.winner,'hunter')
})

test('each ray stops at cover independently, including when the centre is blocked',()=>{
  const {game,hunter,targets:[behind,visible]}=range(2)
  visible.x=.38
  game.boxes=[{x0:-1,x1:.10,y0:0,y1:2,z0:1.9,z1:2.1}]
  game.command(hunter.id,aim(hunter,behind),0)
  const [shot]=game.shots
  assert.deepEqual(shot.hits,[visible.id])
  assert.equal(behind.hp,2)
  assert.equal(visible.hp,1)
  for(const [i,d] of pellets(shot).entries()){
    assert.ok(shot.ranges[i]<=sceneRay(game.boxes,shot,d)*1000)
  }
  assert.ok(shot.ranges[0]<2100)
  game.boxes[0].x1=1
  game.command(hunter.id,aim(hunter,visible),SHOT_MS)
  assert.deepEqual(game.shots[0].hits,[])
  assert.equal(game.shots[0].hit,'')
  assert.equal(visible.hp,1)
})

test('the exposed head or limb of a partly hidden pose can be hit off-centre',()=>{
  const {game,hunter,targets:[target]}=range(1)
  const {pitch}=aim(hunter,target,2)
  target.x=.26
  // A low ledge immediately in front of the figure conceals its torso.
  game.boxes=[{x0:-1,x1:1,y0:0,y1:.16,z0:.08,z1:.09}]
  game.command(hunter.id,{type:'shoot',yaw:0,pitch},0)
  assert.equal(target.hp,1)
  assert.ok(game.shots[0].ty>.12)
  game.boxes[0].y1=.25
  game.command(hunter.id,{type:'shoot',yaw:0,pitch},SHOT_MS)
  assert.equal(target.hp,1)
})

test('free look leaves every joint and bot head target aligned with the physical pose',()=>{
  for(const [index,pose] of [standing,...shapes].entries()){
    const angle=index===0?0:index*.737-2.01
    const legacy={shape:index-1,role:'hider',x:.2,y:1.23,z:-.52,yaw:angle}
    assert.equal(bodyYaw(legacy),angle)
    assert.equal(bodyYaw({...legacy,bodyYaw:null}),angle)
    const c=Math.cos(angle),s=Math.sin(angle)
    const world=([x,y,z])=>({x:legacy.x+c*x+s*z,y:legacy.y+y,z:legacy.z-s*x+c*z})
    const head=world(pose.parts[0].a)
    const origin={x:-.9,y:2.05,z:1.3}
    const probes=pose.parts.map(({a,b})=>{
      const p=world(a.map((v,j)=>(v+b[j])/2))
      const x=p.x-origin.x,y=p.y-origin.y,z=p.z-origin.z,n=Math.hypot(x,y,z)
      const d={x:x/n,y:y/n,z:z/n},distance=playerRay(legacy,origin,d)
      assert.ok(distance<n)
      return {d,distance}
    })
    for(let i=-12;i<=12;i++){
      const p={...legacy,bodyYaw:angle,yaw:i*Math.PI/6}
      assert.equal(bodyYaw(p),angle)
      assert.deepEqual(headCenter(p),head)
      for(const {d,distance} of probes)assert.equal(playerRay(p,origin,d),distance)
    }
  }
})

test('a wall slit exposes the same off-axis head throughout a full camera turn',()=>{
  const target={id:'fixed',role:'hider',hp:2,shape:3,pin:'z+',x:.26,y:0,z:0,bodyYaw:0,yaw:0}
  const shot={seq:7,x:0,y:1.48,z:4,yaw:0,pitch:0,bodyYaw:Math.PI}
  target.y=shot.y-shapes[target.shape].parts[0].a[1]
  const head=headCenter(target)
  const x=head.x*(shot.z-.13)/(shot.z-head.z)
  const board={x0:-1,x1:1,y0:0,y1:3,z0:.13,z1:.132}
  const slit=[{...board,x1:x-.002},{...board,x0:x+.002}]
  // Only the supplemental cone probes can reach this pose. The four-
  // millimetre gap makes an accidental rotation of those probes observable.
  assert.ok(pellets(shot).every(d=>playerRay(target,shot,d)===Infinity))
  const fire=(p,boxes,yaw=shot.yaw)=>{
    const event={...shot,yaw}
    scatter(event,boxes,[p])
    return event
  }
  const expected=fire(target,slit)
  assert.deepEqual(expected.hits,[target.id])
  for(let i=0;i<=36;i++){
    target.yaw=i*Math.PI/18
    assert.deepEqual(fire(target,slit),expected)
    assert.deepEqual(fire(target,[board]).hits,[])
    assert.deepEqual(fire(target,slit,Math.PI).hits,[])
  }
  // Moving the body itself, unlike looking around, must move the hitbox.
  assert.deepEqual(fire({...target,bodyYaw:Math.PI/2},slit).hits,[])
})

test('the cone is circular for all headings, including straight up and down',()=>{
  for(const pitch of [-Math.PI/2,-.4,0,.6,Math.PI/2]){
    const shot={seq:13,yaw:1.97,pitch,x:0,y:2.5,z:0}
    const rays=pellets(shot),axis=rays[0]
    assert.deepEqual(rays,pellets(shot))
    assert.notDeepEqual(rays,pellets({...shot,seq:14}))
    for(const ray of rays){
      assert.ok(Math.abs(Math.hypot(ray.x,ray.y,ray.z)-1)<1e-12)
      assert.ok(ray.x*axis.x+ray.y*axis.y+ray.z*axis.z>=1/Math.hypot(1,SPREAD))
    }
    const target={id:'A',role:'hider',hp:2,shape:5,yaw:-.76,x:0,y:0,z:0}
    const head=headCenter(target)
    for(const k of ['x','y','z'])target[k]=shot[k]+1.6*axis[k]-head[k]
    assert.equal(scatter(shot,[],[target]).length,1)
    target.x+=.42*Math.cos(shot.yaw)
    target.z-=.42*Math.sin(shot.yaw)
    assert.equal(scatter(shot,[],[target]).length,0)
  }
})

test('a checkpoint preserves one volley, cooldown, mixed eliminations and end result',()=>{
  const game=new Game('532481')
  for(const id of ['a','b','c'])game.join(id,id)
  game.command('a',{type:'start'},0)
  const h=game.humans.find(p=>p.role==='hunter')
  const [a,b]=game.humans.filter(p=>p.role==='hider')
  Object.assign(a,{x:-.12,z:4.5,hp:1})
  Object.assign(b,{x:.12,z:4.5})
  const msg=aim(h,{...a,x:.02})
  game.command(h.id,msg,HIDE_MS-1)
  assert.equal(game.sequence,0)
  game.command(h.id,msg,HIDE_MS)
  assert.equal(game.shots[0].kills,1)
  assert.equal(game.shots[0].hits.length,2)
  const restored=unpackGame(JSON.parse(JSON.stringify(packGame(game))))
  assert.deepEqual(restored.snapshot(h.id,HIDE_MS),game.snapshot(h.id,HIDE_MS))
  for(const g of [game,restored]){
    g.command(h.id,msg,HIDE_MS+SHOT_MS-1)
    assert.equal(g.sequence,1)
    g.command(h.id,msg,HIDE_MS+SHOT_MS)
    assert.equal(g.sequence,2)
    assert.equal(g.winner,'hunter')
    assert.deepEqual(g.shots[0].hits,[b.id])
  }
  assert.deepEqual(restored.shots,game.shots)
})

test('clipping pellets to the spread preserves the full scene distances on every map',()=>{
  for(const map of ['home','garage','gallery','studio']){
    const boxes=detailBoxes(map)
    for(const [i,[yaw,pitch]] of [[0,0],[0,-.114],[.67,-.35],[-.68,-.42],[-1.4,.22],[1.5,-Math.PI/2]].entries()){
      const shot={seq:i+1,x:0,y:1.48,z:6.6,yaw,pitch}
      scatter(shot,boxes,[])
      const full=pellets(shot).map(d=>Math.floor(sceneRay(boxes,shot,d)*1000))
      assert.deepEqual(shot.ranges,full,map)
    }
  }
})

// Independent reference for the former dynamic-axis implementation. Include
// the contact sign because placement needs the exact same face at a corner.
function referenceRay(boxes,o,d){
  const axes=['x','y','z'],lo={x:-X,y:0,z:-Z},hi={x:X,y:Y,z:Z}
  let t=Infinity,face
  for(const k of axes){
    if(Math.abs(d[k])<1e-10)continue
    const distance=((d[k]>0?hi[k]:lo[k])-o[k])/d[k]
    if(distance<t){t=distance;face=k}
  }
  const end=Object.fromEntries(axes.map(k=>[k,o[k]+d[k]*t]))
  for(const b of boxes){
    if(axes.some(k=>Math.min(o[k],end[k])>b[k+'1']||Math.max(o[k],end[k])<b[k+'0']))continue
    let near=0,far=t,axis
    for(const k of axes){
      const a=b[k+'0'],z=b[k+'1']
      if(Math.abs(d[k])<1e-10){
        if(o[k]<a||o[k]>z){far=-1;break}
      }else{
        const inv=1/d[k],x=(a-o[k])*inv,y=(z-o[k])*inv
        const entry=Math.min(x,y)
        if(entry>near){near=entry;axis=k}
        far=Math.min(far,Math.max(x,y))
        if(near>far)break
      }
    }
    if(near<=far&&near<t){t=near;face=axis}
  }
  return {t,pin:face&&face+(d[face]<0?'+':'-')}
}

test('direct slabs match dynamic rays for parallel faces, tangencies, boundaries and random boxes',()=>{
  const check=(boxes,o,d)=>{
    const ref=referenceRay(boxes,o,d),contact={}
    assert.equal(sceneRay(boxes,o,d,contact),ref.t)
    assert.equal(contact.pin,ref.pin)
  }
  const cube={x0:1,x1:2,y0:1,y1:2,z0:1,z1:2}
  for(const [o,d] of [
    [[0,1,1],[1,0,-0]],[[3,1,1],[-1,0,0]],[[0,0,0],[1,1,1]],
    [[0,0,1.5],[1,2,0]],[[0,0,1.5],[1,2+Number.EPSILON*2,0]],
    [[1,1.5,1.5],[-1,0,0]],[[1.5,1.5,1.5],[0,1,0]],
    [[0,1-1e-11,1.5],[1,9e-11,0]],[[0,1-1e-11,1.5],[1,1e-10,0]],
    [[X,Y,Z],[1,1,1]],[[-X,0,-Z],[-1,0,0]],[[X,0,-Z],[-2*X,Y,2*Z]],
    [[0,2,0],[1,0,0]],[[0,2,0],[0,-1,0]],[[0,2,0],[0,0,1]]
  ]){
    const point=([x,y,z])=>({x,y,z})
    check([cube],point(o),point(d))
    check([],point(o),point(d))
  }
  let seed=452
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const point=()=>({x:(random()*2-1)*X,y:random()*Y,z:(random()*2-1)*Z})
  const component=()=>random()<.15?0:random()*2-1
  for(let batch=0;batch<64;batch++){
    const boxes=Array.from({length:24},()=>{
      const {x,y,z}=point()
      return {x0:x,x1:x+random()*2,y0:y,y1:y+random()*1.3,z0:z,z1:z+random()*2}
    })
    for(let i=0;i<64;i++){
      const d={x:component(),y:component(),z:component()}
      if(!d.x&&!d.y&&!d.z)d.x=1
      const o=point()
      if(i%4===0)o.x=boxes[0].x0
      if(i%5===0)o.z=boxes[0].z1
      check(boxes,o,d)
    }
  }
})

test('bots fire one authoritative spread and can eliminate more than one target',()=>{
  const {game,hunter,targets:[a,b]}=range(2)
  // Force an already-acquired target. A seeded event chooses a direct shot.
  Object.assign(hunter,{bot:true,brain:{target:a.id,fireAt:0}})
  a.hp=b.hp=1
  b.x=.25
  withEventSeed(42,()=>game.tick(1))
  assert.equal(game.shots.length,1)
  assert.equal(game.shots[0].id,hunter.id)
  assert.equal(game.shots[0].kills,2)
  assert.equal(game.winner,'hunter')
})

test('3× zoom projects the same cone and replayed snapshots render one burst',async t=>{
  const {View}=await import('../public/render.mjs')
  const {Scene,Vector3,PerspectiveCamera}=await import('three')
  const hud={}
  globalThis.document={getElementById:()=>({style:{setProperty(k,v){hud[k]=parseFloat(v)}}})}
  globalThis.window={}
  globalThis.innerHeight=720
  t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.innerHeight})
  const view=Object.assign(Object.create(View.prototype),{
    actors:new Map(),scene:new Scene(),boxes:[],focus:new Vector3(),effects:[],
    camera:new PerspectiveCamera(64,16/9,.004,60),handsCam:new PerspectiveCamera(62,16/9,.01,2),
    renderer:{render(){},clearDepth(){}},lastShot:0,hands:new Scene()
  })
  const {game,hunter,partner,targets:[a,b]}=range(2)
  b.x=.21
  game.command(hunter.id,aim(hunter,a),0)
  const room=game.snapshot(hunter.id,0)
  // Reuse a separately created hunter's identical weapon mesh for the overlay.
  view.updateActor({...partner,id:'extra'},.016,0,false)
  view.firstGun=view.actors.get('extra').model.userData.weapon
  view.hands.add(view.firstGun)
  view.zoom(false)
  const normal=hud['--spread']
  assert.ok(Math.abs(normal-innerHeight*SPREAD/Math.tan(32*Math.PI/180))<1e-6)
  view.zoom(true)
  assert.ok(Math.abs(hud['--spread']-3*normal)<1e-6)
  const frame=()=>view.draw(room,hunter.id,hunter.yaw,hunter.pitch,.016,0)
  frame()
  assert.equal(view.effects.length,1)
  assert.ok(view.effects[0].streaks.count>=13)
  assert.equal(view.firstGun.userData.flash.visible,true)
  frame()
  assert.equal(view.effects.length,1)
  for(let i=0;i<22;i++)frame()
  assert.equal(view.effects.length,0)
  assert.equal(view.firstGun.userData.flash.visible,false)
  assert.ok(view.firstGun.userData.pump.position.z<1e-6)
  const s=room.shots[0]
  view.trace({id:'legacy',x:s.x,y:s.y,z:s.z,tx:s.tx,ty:s.ty,tz:s.tz,hit:s.hit},false)
  assert.equal(view.effects[0].streaks.count,1)
})

test('the hunter gets one hit cue per volley, including legacy and mixed results',async t=>{
  const nodes=new Map(),sounds=[]
  const getElementById=id=>{
    if(!nodes.has(id))nodes.set(id,{animate(){},style:{setProperty(){}},classList:{toggle(){}}})
    return nodes.get(id)
  }
  globalThis.document={getElementById,querySelectorAll:()=>[]}
  globalThis.window={}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  const {Match}=await import('../public/match.mjs')
  const match=Object.assign(Object.create(Match.prototype),{
    active:true,lastShot:0,sound:name=>sounds.push(name),toast(){}
  })
  const {game,hunter,targets:[a,b]}=range(2)
  a.hp=1;b.x=.24
  game.command(hunter.id,aim(hunter,a),0)
  const room=game.snapshot(hunter.id,0)
  match.receive(room)
  match.receive(room)
  assert.equal(getElementById('hit').textContent,'命中 2 人 · 淘汰 1 人')
  assert.deepEqual(sounds,['start','hit'])
  match.receive({...room,shots:[{id:hunter.id,seq:2,hit:b.id}]})
  assert.equal(getElementById('hit').textContent,'命中 1 枪')
  assert.deepEqual(sounds,['start','hit','hit'])
})
