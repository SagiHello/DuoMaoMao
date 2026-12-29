import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Game,HIDE_MS,HUNT_MS,packGame,unpackGame,predictPlayer} from '../public/engine.mjs'
import {fits,size,playerRay,Y,Z,EPS,faceOffset,supportFace} from '../public/space.mjs'

function match(){
  const g=new Game('123456')
  g.join('a','甲')
  g.join('b','乙')
  g.start(0)
  return [g,g.humans.find(p=>p.role==='hider'),g.humans.find(p=>p.role==='hunter')]
}
const eye={x:0,y:3.6,z:4.5}
const ceiling={type:'place',eye,dir:{x:0,y:1,z:0}}
const wall={type:'place',eye,dir:{x:0,y:0,z:1}}

test('placing on ceilings and walls retains contact across poses, idle ticks and checkpoints',()=>{
  const [g,p,hunter]=match()
  assert.equal(p.color,'#ffffff')
  for (const msg of [ceiling,wall]){
    g.command(p.id,{type:'input',forward:1,jump:true},g.at)
    assert.equal(g.command(p.id,msg,g.at),'')
    const top=msg===ceiling
    for(const shape of [0,1,2,3,4,5,6,7,-1]){
      assert.equal(g.command(p.id,{type:'skin',shape},g.at),'')
      g.tick(g.at+200)
      assert.equal(p.pin,top?'y-':'z-')
      assert.ok(Math.abs(top?p.y+size(p).h-Y:p.z+faceOffset(size(p),p.pin)-Z)<EPS)
      assert.equal(supportFace(g.boxes,p).pin,p.pin)
      assert.ok(fits(g.boxes,p.x,p.y,p.z,size(p)))
    }
    assert.equal(g.snapshot(hunter.id,g.at).players.find(q=>q.id===p.id).pin,undefined)
    const restored=unpackGame(JSON.parse(JSON.stringify(packGame(g))))
    restored.tick(g.at+100)
    assert.deepEqual(restored.snapshot(p.id,restored.at).players,g.snapshot(p.id,g.at).players)
  }
})

test('movement or a jump releases a wall placement on both the client and server',()=>{
  for(const input of [{forward:1},{jump:true}]){
    const [g,p]=match()
    assert.equal(g.command(p.id,wall,0),'')
    const local=g.snapshot(p.id,0).players.find(q=>q.id===p.id)
    const y=p.y
    predictPlayer(local,g.map,input,.01)
    g.command(p.id,{type:'input',...input},0)
    g.tick(10)
    assert.equal(p.pin,undefined)
    assert.equal(local.pin,undefined)
    assert.equal(local.y,p.y)
    assert.ok(input.jump?p.y>y:p.y<y)
  }
})

test('sideways movement sticks to walls and undersides, releasing into free space for all nine poses',()=>{
  for(const msg of [wall,ceiling])for(let shape=-1;shape<8;shape++){
    const [g,p]=match()
    assert.equal(g.command(p.id,{type:'skin',shape},0),'')
    assert.equal(g.command(p.id,{...msg,yaw:.53},0),'')
    const local=g.snapshot(p.id,0).players.find(q=>q.id===p.id),start=p.x
    for(let i=1;i<=8;i++){
      const input={yaw:0,right:1,jump:i===8}
      predictPlayer(local,g.map,input,.01)
      g.command(p.id,{type:'input',...input},g.at)
      g.tick(i*10)
      assert.ok(fits(g.boxes,p.x,p.y,p.z,size(p)))
      for(const k of ['pin','x','y','z','bodyYaw'])assert.equal(local[k],p[k])
      if(i===8){
        assert.equal(p.pin,undefined)
        assert.equal(p.bodyYaw,0)
        assert.ok(msg===ceiling?p.vy<0:p.vy>0)
      }else{
        assert.ok(p.x>start)
        assert.equal(p.bodyYaw,.53)
        assert.equal(supportFace(g.boxes,p)?.pin,msg===ceiling?'y-':'z-')
      }
    }
  }
})

test('looking around before first placement does not change the body until movement starts',()=>{
  const [g,p]=match(),initial=p.yaw
  const local=g.snapshot(p.id,0).players.find(q=>q.id===p.id)
  for(let i=0;i<=8;i++){
    const yaw=i*Math.PI/3,forward=i===8?1:0
    const input={type:'input',yaw,forward}
    g.command(p.id,input,g.at)
    predictPlayer(local,g.map,input,.01)
    g.tick(g.at+10)
    assert.equal(p.bodyYaw,forward?yaw%(2*Math.PI):initial)
    assert.equal(p.bodyYaw,local.bodyYaw)
  }
})

test('a diagonal move along the ceiling slides past the wall while keeping contact',()=>{
  const [g,p]=match()
  assert.equal(g.command(p.id,{...ceiling,eye:{x:9.88,y:4.4,z:0},yaw:0},0),'')
  const x=p.x,z=p.z
  g.command(p.id,{type:'input',yaw:0,forward:1,right:1},0)
  g.tick(100)
  assert.ok(p.x>=x&&p.z<z-.1)
  assert.equal(supportFace(g.boxes,p)?.pin,'y-')
  assert.ok(fits(g.boxes,p.x,p.y,p.z,size(p)))
})

test('a pre-update checkpoint recovers wall contact before the first look or fold',()=>{
  const [g,p]=match()
  Object.assign(p,{pin:'z-',x:0,y:3.52,z:7.958,yaw:0,onGround:true})
  delete p.bodyYaw
  const restored=unpackGame(JSON.parse(JSON.stringify(packGame(g))))
  const q=restored.players.get(p.id)
  assert.equal(supportFace(restored.boxes,q)?.pin,p.pin)
  assert.equal(restored.command(q.id,{type:'input',yaw:1.31},10),'')
  assert.equal(restored.command(q.id,{type:'skin',shape:0},20),'')
  assert.equal(supportFace(restored.boxes,q)?.pin,p.pin)
  assert.equal(q.bodyYaw,0)
})

test('jumping off a tapered cup clears its walking bounds and keeps predictions in sync',()=>{
  for(const dx of [0,-.09,.09]){
    const [g,p]=match()
    assert.equal(g.command(p.id,{type:'place',eye:{x:-1.279+dx,y:1.141,z:1.126},dir:{x:0,y:0,z:-1}},0),'')
    const local=g.snapshot(p.id,0).players.find(q=>q.id===p.id)
    assert.ok(p.normal)
    const command={type:'input',jump:true}
    g.command(p.id,command,0)
    predictPlayer(local,g.map,command,.01)
    g.tick(10)
    assert.ok(fits(g.boxes,p.x,p.y,p.z,size(p)))
    assert.equal(p.pin,undefined)
    assert.equal(p.normal,undefined)
    assert.ok(p.vy>0)
    for(const key of ['x','y','z','pin','normal','bodyYaw','vy'])assert.equal(local[key],p[key])
  }
})

test('placement spans the countdown and rejects invalid rays, hunters and finished rounds',()=>{
  const [g,p,hunter]=match()
  assert.ok(g.command(hunter.id,wall,0))
  for(const invalid of [{eye:null},{eye:{...eye,x:11}},{dir:{x:NaN,y:1,z:0}},{dir:{x:0,y:0,z:0}}]){
    assert.ok(g.command(p.id,{...wall,...invalid},0))
    assert.equal(p.pin,undefined)
  }
  assert.equal(g.command(p.id,ceiling,HIDE_MS-1),'')
  assert.equal(g.command(p.id,wall,HIDE_MS),'')
  assert.equal(g.phase,'hunt')
  assert.equal(p.pin,'z-')
  assert.ok(g.command(hunter.id,wall,HIDE_MS))
  assert.equal(g.command(p.id,ceiling,HIDE_MS+HUNT_MS-1),'')
  assert.ok(g.command(p.id,wall,HIDE_MS+HUNT_MS))
  assert.equal(p.pin,'y-')
  assert.equal(g.phase,'end')
})

test('a shot through the gap between the legs misses while a shot into a leg hits',()=>{
  const p={role:'hider',shape:-1,x:0,y:0,z:0,yaw:0}
  const shot=x=>playerRay(p,{x,y:.015,z:1},{x:0,y:0,z:-1})
  assert.equal(shot(0),Infinity)
  assert.ok(shot(.011)<1)
})
