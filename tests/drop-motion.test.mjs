import assert from 'node:assert/strict'
import test from 'node:test'
import {Game,packGame,unpackGame,predictPlayer,withEventSeed,HIDE_MS} from '../public/engine.mjs'
import {bodyYaw,poseBounds,fits,size,supportFace} from '../public/space.mjs'
import {Flight} from '../public/flight.mjs'
import {standing,shapes} from '../public/world.mjs'

const xyz=(x,y,z)=>({x,y,z})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const wall={type:'place',eye:xyz(0,3.6,4.5),dir:xyz(0,0,1),yaw:.53}
const down=(x,y,z,yaw=.53)=>({type:'place',eye:xyz(x,y,z),dir:xyz(0,-1,0),yaw})
function drop(map,shape,ray){
  const g=new Game()
  g.join('a','Alice')
  g.join('b','Bob')
  g.command('a',{type:'setup',map},0)
  withEventSeed(131,()=>g.command('a',{type:'start'},0))
  const p=g.humans.find(p=>p.role==='hider')
  const send=msg=>assert.equal(g.command(p.id,msg,g.at),'')
  send({type:'skin',shape})
  const flight=Object.assign(Object.create(Flight.prototype),{
    map,yaw:ray.yaw,status:'selected',view:{preview(){}}
  })
  flight.choose(ray,p)
  assert.ok(flight.at)
  send({type:'place',...flight.ray})
  assert.ok(distance(flight.at,p)<1e-6)
  const walk=input=>send({type:'input',yaw:flight.facing,...input})
  return {g,p,walk,send,yaw:flight.facing}
}

function checkPose(g,p){
  assert.ok(fits(g.boxes,p.x,p.y,p.z,size(p)))
  if(p.pin)assert.ok(supportFace(g.boxes,p))
}


test('all poses move with the real post-drop heading and remain flush while climbing and strafing',()=>{
  for(let shape=-1;shape<shapes.length;shape++){
    const {g,p,walk}=drop('home',shape,wall)
    const fixed=p.bodyYaw
    assert.equal(p.pin,'z-')
    for(const [input,axis,sign] of [
      [{forward:1},'y',1],[{forward:-1},'y',-1],[{right:1},'x',-1],[{right:-1},'x',1]
    ]){
      const before={...p}
      walk(input)
      g.tick(g.at+80)
      assert.ok(sign*(p[axis]-before[axis])>.08,'shape '+shape+' '+axis+' '+sign)
      assert.equal(p.bodyYaw,fixed)
      assert.equal(p.pin,before.pin)
      assert.equal(p.z,before.z)
      assert.equal(p.moving,true)
      checkPose(g,p)
    }
    const pause={...p}
    walk({})
    g.tick(g.at+150)
    assert.equal(distance(p,pause),0)
    assert.equal(p.moving,false)
    walk({jump:true})
    g.tick(g.at+50)
    assert.equal(p.pin,undefined)
    assert.ok(p.y>pause.y)
    checkPose(g,p)
  }
})

test('a pose inside a tight gap can walk out without pushing the whole walking envelope through scenery',()=>{
  for(const [map,shape,ray,input,min] of [
    ['home',-1,down(-5.889,1.96,7.576),{forward:-1},.05],
    ['garage',3,down(-5.052,.693,.751),{forward:1},.26],
    ['garage',-1,down(-4.543,1.395,1.808,0),{right:-1},.55],
    ['gallery',5,{...wall,eye:xyz(-3.407,.851,2.189),yaw:0},{right:1},.35],
    ['studio',3,down(-5.557,1.916,7.449),{right:1},.26]
  ]){
    const {g,p,walk,yaw}=drop(map,shape,ray)
    const start={...p},local=g.snapshot(p.id,0).players.find(q=>q.id===p.id)
    walk(input)
    for(let i=1;i<=15;i++){
      const prev={...p},dt=1/60
      g.tick(g.at+1000*dt)
      predictPlayer(local,map,{yaw,...input},dt)
      if(i===1)assert.ok(distance(p,prev)<.055,map)
      assert.ok(distance(p,local)<1e-6,map+' prediction')
      assert.equal(p.tight,local.tight)
      assert.equal(p.pin,local.pin)
      if(p.tight)assert.equal(p.bodyYaw,start.bodyYaw)
      checkPose(g,p)
    }
    assert.ok(distance(p,start)>min,map+' '+distance(p,start))
  }
})


test('jumping past stacked shelves preserves falling speed until the body actually lands',()=>{
  for(const [shape,ray] of [
    [5,{...wall,eye:xyz(0,3.6,0),dir:xyz(0,0,-1),yaw:0}],
    [-1,{...wall,eye:xyz(-7,4.41,-3),dir:xyz(0,1,0)}],
    [0,{...wall,eye:xyz(0,3.6,-3),dir:xyz(1,0,0)}]
  ]){
    const {g,p,walk}=drop('home',shape,ray)
    walk(shape===0?{right:-1}:{jump:true})
    for(let i=0;i<90;i++){
      if(i===6)walk({})
      const prevVy=p.vy
      g.tick(g.at+1000/60)
      checkPose(g,p)
      if(!p.pin&&p.onGround)break
      if(prevVy< -1)assert.ok(p.vy<=prevVy,'interrupted fall '+[shape,i,p.x,p.y,p.z,prevVy,p.vy,p.tight])
    }
    assert.equal(p.onGround,true)
    assert.equal(p.vy,0)
    assert.equal(p.pin,undefined)
    const pose=poseBounds(shapes[p.shape]||standing,bodyYaw(p))
    assert.ok(!fits(g.boxes,p.x,p.y,p.z,pose,xyz(0,-.0002,0)))
    const rest={...p}
    walk({})
    g.tick(g.at+200)
    assert.equal(distance(rest,p),0)
  }
})

test('tight motion survives saves, stays secret during hiding and clears on a new placement or round',()=>{
  const {g,p,walk,send}=drop('studio',3,down(-5.557,1.916,7.449))
  assert.equal(p.placementId,1)
  walk({right:1})
  g.tick(100)
  assert.equal(p.tight,true)
  const before={...p}
  send({type:'skin',color:'#beaf30'})
  assert.equal(distance(before,p),0)
  const hidden=g.snapshot(g.humans.find(q=>q.id!==p.id).id,100).players.find(q=>q.id===p.id)
  assert.equal(hidden.tight,undefined)
  assert.equal(hidden.placementId,undefined)
  const saved=unpackGame(JSON.parse(JSON.stringify(packGame(g))))
  g.tick(200)
  saved.tick(200)
  const other=saved.players.get(p.id)
  assert.equal(other.placementId,1)
  assert.equal(other.tight,p.tight)
  assert.equal(distance(other,p),0)
  g.tick(HIDE_MS+5)
  assert.ok(g.command(p.id,{...wall,dir:xyz(0,0,0)},g.at))
  assert.equal(p.placementId,1)
  send({...wall,eye:xyz(-6,3.6,0)})
  assert.equal(p.placementId,2)
  assert.equal(p.tight,undefined)
  const y=p.y
  walk({forward:1,yaw:Math.PI})
  g.tick(g.at+90)
  assert.ok(p.y>y+.08)
  g.reset()
  const next=g.players.get(p.id)
  assert.equal(next.placementId,undefined)
  assert.equal(next.tight,undefined)
})
