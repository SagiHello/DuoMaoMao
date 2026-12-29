import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {roomRequest} from '../cloud/rooms.mjs'
import {CloudRoom} from '../public/cloud.mjs'
import {HIDE_MS,SHOT_MS} from '../public/engine.mjs'
import {EPS,Y,Z,size,headCenter,playerRay,sceneRay} from '../public/space.mjs'
import {detailBoxes} from '../public/surfaces.mjs'
import {aimRay} from '../public/shotgun.mjs'

const eye={x:0,y:3.6,z:4.5}
const wall={type:'place',eye,dir:{x:0,y:0,z:1},yaw:.73}
const ceiling={type:'place',eye,dir:{x:0,y:1,z:0},yaw:-.45}
const player=(state,user)=>state.players.find(p=>p.id===user.id)
const pose=({x,y,z,shape,pin,bodyYaw})=>({x,y,z,shape,pin,bodyYaw})

async function match(t){
  const sql=new DatabaseSync(':memory:')
  t.after(()=>sql.close())
  sql.exec(readFileSync(new URL('../drizzle/0000_rooms.sql',import.meta.url),'utf8'))
  const db={prepare:q=>({bind:(...args)=>({
    first:async()=>sql.prepare(q).get(...args),run:async()=>sql.prepare(q).run(...args)
  })})}
  const call=async(data,at=0)=>{
    const pending=[]
    const reply=await roomRequest(db,{waitUntil:p=>pending.push(p)},data,at)
    await Promise.all(pending)
    assert.equal(reply.error,undefined)
    return reply
  }
  const host=await call({type:'create',name:'甲',map:'home'})
  const {code}=host.state
  const group=[host]
  for(const name of ['乙','丙'])group.push(await call({type:'join',code,name}))
  const users=group.map(({state,token})=>({id:state.id,token}))
  let seq=0
  const packet=(u,commands=[],round)=>({type:'sync',code,token:u.token,seq:++seq,commands,round})
  const sync=(u,at,commands,round)=>call(packet(u,commands,round),at)
  const {state}=await sync(users[0],0,[{type:'start'}])
  const roles=role=>users.filter(u=>player(state,u).role===role)
  const keepAlive=async()=>{
    for(let at=12000;at<HIDE_MS;at+=12000)for(const u of users)await sync(u,at)
  }
  return {code,call,packet,sync,keepAlive,round:state.round,
    hunter:roles('hunter')[0],hiders:roles('hider')}
}

// Measure the actual capsule end caps, independently of the placement box.
// A yaw-independent walking radius would leave a visible gap on this wall.
function checkContact(p,pin,plane=pin==='z-'?Z:Y,box,facet){
  assert.equal(p.pin,pin)
  const c=Math.cos(p.bodyYaw),s=Math.sin(p.bodyYaw)
  const sign=pin[1]==='-'?1:-1
  const n=facet||{x:0,y:0,z:0,[pin[0]]:-sign,d:-sign*plane}
  const ends=size(p).parts.flatMap(({a,b,r})=>[a,b].map(([x,y,z])=>{
    const point={x:p.x+c*x+s*z,y:p.y+y,z:p.z-s*x+c*z}
    for(const k of ['x','y','z'])point[k]-=n[k]*r
    return point
  }))
  const gap=Math.min(...ends.map(q=>q.x*n.x+q.y*n.y+q.z*n.z))-n.d
  assert.ok(Math.abs(gap)<EPS,'surface gap in metres: '+gap)
  if(box)assert.ok(ends.some(q=>['x','y','z'].every(k=>q[k]>=box[k+'0']-EPS&&q[k]<=box[k+'1']+EPS)),
    'a contact point must land on the selected face, not beyond its edge')
}

function headShot(hunter,p){
  const origin={x:hunter.x,y:hunter.y+1.48,z:hunter.z}
  const head=headCenter(p)
  const x=head.x-origin.x,y=head.y-origin.y,z=head.z-origin.z
  const command={type:'shoot',yaw:Math.atan2(-x,-z),pitch:Math.atan2(y,Math.hypot(x,z))}
  const ray=aimRay(command)
  const distance=playerRay(p,origin,ray)
  assert.ok(Number.isFinite(distance))
  return {origin,head,ray,distance,command}
}

test('cloud placement: teammates see the pose before reveal, hunters see no placement or body heading',async t=>{
  const {sync,hunter,hiders:[a,b],round}=await match(t)
  const blind=player((await sync(hunter,1)).state,a)
  const blocked=await sync(hunter,10,[{...wall,role:'hider',id:a.id}])
  assert.ok(blocked.warning)
  assert.equal(player(blocked.state,hunter).pin,undefined)
  const result=await sync(a,30,[{type:'skin',shape:3},{...wall,round},
    {type:'input',yaw:-2.3,pitch:.5}],round)
  assert.equal(result.warning,undefined)
  const p=player(result.state,a)
  assert.equal(p.bodyYaw,wall.yaw)
  assert.equal(p.yaw,-2.3)
  checkContact(p,'z-')
  assert.deepEqual(player((await sync(b,250)).state,a),p)
  const hidden=player((await sync(hunter,400)).state,a)
  assert.deepEqual(hidden,blind)
  assert.equal('bodyYaw' in hidden,false)
  assert.equal('pin' in hidden,false)
  for(const yaw of ['0',null,1e8]){
    const denied=await sync(a,410,[{...ceiling,yaw}],round)
    assert.ok(denied.warning)
    assert.deepEqual(player(denied.state,a),p)
  }
})

test('cloud placement: changing pose after turning the camera preserves contact on all six face directions',async t=>{
  const {sync,hiders:[a,b]}=await match(t)
  const boxes=detailBoxes('home')
  let at=100
  for(const axis of ['x','y','z'])for(const sign of [-1,1]){
    const dir={x:0,y:0,z:0,[axis]:sign}
    const pin=axis+(sign<0?'+':'-')
    // Aim just inside the frame at the right wall. A simple offset along
    // X leaves the closest limb outside the frame after folding.
    const origin=pin==='x-'?{...eye,z:4.431}:eye,contact={}
    const plane=origin[axis]+sign*sceneRay(boxes,origin,dir,contact)
    const placed=await sync(a,at,[{type:'skin',shape:3},{...wall,eye:origin,dir}])
    assert.equal(placed.warning,undefined)
    checkContact(player(placed.state,a),pin,plane,contact.box,contact.plane)
    const folded=await sync(a,at+100,[{type:'input',yaw:2.1,pitch:-.3},{type:'skin',shape:6}])
    assert.equal(folded.warning,undefined)
    const q=player((await sync(b,at+300)).state,a)
    assert.equal(q.shape,6)
    assert.equal(q.bodyYaw,wall.yaw)
    checkContact(q,pin,plane,contact.box,contact.plane)
    at+=500
  }
})

test('cloud placement: a drag crossing 120 s succeeds, looking around keeps the body hittable and moving never heals',async t=>{
  const {call,packet,sync,hunter,hiders:[a,b],round,keepAlive}=await match(t)
  await keepAlive()
  const before=await sync(a,HIDE_MS-1,[{type:'skin',shape:3},ceiling],round)
  assert.equal(before.state.phase,'hide')
  checkContact(player(before.state,a),'y-')
  const drag=packet(a,[{type:'input',yaw:-2,forward:1,jump:true},
    {...wall,round,x:99,y:-3,z:20,pin:'x+',bodyYaw:2.9,hp:99}],round)
  const result=await call(drag,HIDE_MS)
  assert.equal(result.state.phase,'hunt')
  assert.equal(result.warning,undefined)
  const p=player(result.state,a)
  assert.equal(p.hp,2)
  assert.equal(p.bodyYaw,wall.yaw)
  checkContact(p,'z-')
  const denied=await sync(hunter,HIDE_MS+1,[{...ceiling,id:a.id,role:'hider'}])
  assert.ok(denied.warning)
  assert.equal(player(denied.state,hunter).pin,undefined)
  assert.deepEqual(player(denied.state,a),p)
  const shot=headShot(player(denied.state,hunter),p)
  let at=HIDE_MS
  for(const yaw of [0,Math.PI/2,Math.PI,1.5*Math.PI,2*Math.PI-.01]){
    at+=200 // Force a checkpoint between view updates.
    const input={type:'input',yaw,pitch:Math.cos(yaw),bodyYaw:yaw}
    const q=player((await sync(a,at,[input])).state,a)
    assert.ok(Math.abs(Math.sin(q.yaw-yaw))<EPS&&Math.cos(q.yaw-yaw)>0)
    assert.equal(q.pitch,input.pitch)
    assert.deepEqual(pose(q),pose(p))
    checkContact(q,'z-')
    assert.deepEqual(headCenter(q),shot.head)
    assert.equal(playerRay(q,shot.origin,shot.ray),shot.distance)
    assert.deepEqual(player((await sync(b,at+5)).state,a),q)
  }
  const hit=await sync(hunter,at+10,[shot.command])
  assert.equal(player(hit.state,a).hp,1)
  assert.deepEqual(hit.state.shots.at(-1).hits,[a.id])
  assert.equal(hit.state.shots.at(-1).ranges[0],Math.floor(shot.distance*1000))
  const moved=await sync(a,at+30,[{...ceiling,hp:2}],round)
  assert.equal(moved.warning,undefined)
  const q=player(moved.state,a)
  assert.equal(q.hp,1)
  assert.equal(q.bodyYaw,ceiling.yaw)
  checkContact(q,'y-')
  assert.deepEqual(player((await call(drag,at+200)).state,a),q,'a retry cannot undo a newer placement')
  const second=headShot(player(moved.state,hunter),q)
  const kill=await sync(hunter,at+10+SHOT_MS,[second.command])
  const dead=player(kill.state,a)
  assert.equal(dead.hp,0)
  assert.equal(kill.state.phase,'hunt','a teammate is still alive')
  const retry=await sync(a,at+20+SHOT_MS,[{...wall,role:'hider',hp:2,id:b.id}],round)
  assert.ok(retry.warning)
  assert.deepEqual(player(retry.state,a),dead)
  assert.deepEqual(player(retry.state,b),player(kill.state,b))
})

test('cloud placement: late packets cannot move a survivor during results or pin them in a rematch',async t=>{
  const {call,code,packet,sync,hunter,hiders,round}=await match(t)
  const saved=new Map()
  for(const u of hiders){
    const drag=packet(u,[{...wall,round}],round)
    saved.set(u.id,drag)
    assert.equal((await call(drag,100)).warning,undefined)
  }
  await call({type:'leave',code,token:hunter.token},200)
  const end=(await sync(hiders[0],250)).state
  assert.equal(end.phase,'end')
  const late=await sync(hiders[0],300,[ceiling],round)
  assert.ok(late.warning)
  assert.deepEqual(late.state.players,end.players)
  const host=hiders.find(u=>u.id===end.host)
  const next=(await sync(host,400,[{type:'start'}])).state
  assert.equal(next.round,round+1)
  const u=hiders.find(u=>player(next,u).role==='hider')
  const fresh=player((await sync(u,410)).state,u)
  assert.equal(fresh.pin,undefined)
  assert.deepEqual(player((await call(saved.get(u.id),420)).state,u),fresh)
  for(const [commandRound,envelopeRound] of [[round,undefined],[undefined,round],[round,next.round],[next.round,round]]){
    const old=await sync(u,430,[{...wall,round:commandRound}],envelopeRound)
    assert.ok(old.warning)
    assert.deepEqual(player(old.state,u),fresh)
  }
  const current=await sync(u,450,[{...ceiling,round:next.round}],next.round)
  assert.equal(current.warning,undefined)
  checkContact(player(current.state,u),'y-')
})

test('cloud placement: the browser stamps the round even without paint or chat in the packet',()=>{
  const room=Object.create(CloudRoom.prototype)
  let packet
  Object.assign(room,{seq:9,state:{phase:'hunt',round:3,players:[]},commands:[],placeIds:new WeakMap(),placeSerial:0,schedule(){},
    exchange:p=>{packet=p},notify:assert.fail})
  room.send(wall)
  room.sync()
  assert.equal(packet.round,3)
  assert.deepEqual(packet.commands,[wall])
})
