import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Game,HIDE_MS,packGame,unpackGame,predictPlayer} from '../public/engine.mjs'
import {fits,size,playerRay,Y,Z,EPS} from '../public/space.mjs'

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
    for(const shape of [0,3,7,-1]){
      assert.equal(g.command(p.id,{type:'skin',shape},g.at),'')
      g.tick(g.at+200)
      assert.equal(p.pin,top?'y-':'z-')
      assert.ok(Math.abs(top?p.y+size(p).h-Y:p.z+size(p).d/2-Z)<EPS)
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

test('placement rejects invalid rays, hunters and requests at the hunting deadline',()=>{
  const [g,p,hunter]=match()
  assert.ok(g.command(hunter.id,wall,0))
  for(const invalid of [{eye:null},{eye:{...eye,x:11}},{dir:{x:NaN,y:1,z:0}},{dir:{x:0,y:0,z:0}}]){
    assert.ok(g.command(p.id,{...wall,...invalid},0))
    assert.equal(p.pin,undefined)
  }
  assert.equal(g.command(p.id,ceiling,HIDE_MS-1),'')
  assert.ok(g.command(p.id,wall,HIDE_MS))
  assert.equal(g.phase,'hunt')
  assert.equal(p.pin,'y-')
})

test('a shot through the gap between the legs misses while a shot into a leg hits',()=>{
  const p={role:'hider',shape:-1,x:0,y:0,z:0,yaw:0}
  const shot=x=>playerRay(p,{x,y:.015,z:1},{x:0,y:0,z:-1})
  assert.equal(shot(0),Infinity)
  assert.ok(shot(.011)<1)
})
