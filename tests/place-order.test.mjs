import test from 'node:test'
import assert from 'node:assert/strict'
import {CloudRoom} from '../public/cloud.mjs'
import {Game,HIDE_MS} from '../public/engine.mjs'

const wall={type:'place',eye:{x:0,y:3.6,z:4.5},dir:{x:0,y:0,z:1},yaw:.51,round:1}
const ceiling={...wall,dir:{x:0,y:1,z:0}}
const still={type:'input',yaw:0,pitch:0,right:0,forward:0,jump:false}
const jump={...still,jump:true}
const walk={...still,right:1}

function client(t,state={phase:'hunt',round:1,players:[]}){
  const previous=globalThis.document
  globalThis.document=Object.assign(new EventTarget(),{getElementById:()=>({})})
  const warnings=[]
  const room=new CloudRoom(()=>{},text=>warnings.push(text),assert.fail)
  room.state=state
  room.session={code:'123456',token:'a'.repeat(32)}
  room.schedule=()=>{}
  const packets=[]
  room.exchange=packet=>packets.push(packet)
  const send=(...actions)=>actions.forEach(action=>room.send(action))
  const sync=()=>{
    room.sync()
    const packet=packets.at(-1)
    assert.ok(Buffer.byteLength(JSON.stringify(packet))<=4096)
    assert.ok(packet.commands.length<=10)
    return packet
  }
  t.after(()=>{
    room.session=null
    room.close()
    if(previous===undefined)delete globalThis.document
    else globalThis.document=previous
  })
  return {room,packets,send,sync,warnings,exchange:CloudRoom.prototype.exchange.bind(room)}
}

test('cloud placement: neutral, drop and quick jump agree with the authoritative simulation across reveal',async t=>{
  const game=new Game('123456')
  game.join('a','A')
  game.join('b','B')
  game.start(0)
  const id=game.humans.find(p=>p.role==='hider').id
  const {room,send,sync,exchange,warnings}=client(t,game.snapshot(id,0))
  const {Match}=await import('../public/match.mjs')
  const match=Object.assign(Object.create(Match.prototype),{active:true,pending:[]})
  let clock=100,at=HIDE_MS
  t.mock.method(performance,'now',()=>clock)
  t.mock.method(globalThis,'fetch',async(_url,{body})=>{
    for(const cmd of JSON.parse(body).commands){
      const error=game.command(id,cmd,at)
      if(error)warnings.push(error)
    }
    clock+=100
    return Response.json({state:game.snapshot(id,at)})
  })
  for(const after of [false,true]){
    send(after?still:jump,wall,after?jump:still,still)
    const packet=sync()
    assert.equal(packet.round,game.round)
    assert.deepEqual(packet.commands,[wall,after?jump:still])
    await exchange(packet,clock)
    assert.deepEqual(warnings,[])
    assert.equal(room.state.phase,'hunt')
    assert.equal(room.state.localInput.jump,after)
    assert.equal(room.state.localInputAt,clock-100)
    match.state=room.state
    match.me=room.state.players.find(p=>p.id===id)
    match.reconcile(match.state,match.me)
    game.tick(at+=100)
    const server=game.players.get(id)
    assert.equal(server.pin,after?undefined:'z-')
    const local=match.local.player
    for(const key of ['pin','onGround'])assert.equal(local[key],server[key],key)
    for(const key of ['x','y','z','vy'])assert.ok(Math.abs(local[key]-server[key])<1e-9,key)
  }
})

test('cloud placement: old input-first batches stop prediction at the last drop, including a retry',async t=>{
  const {room,exchange}=client(t)
  const legacy={type:'place',eye:wall.eye,dir:wall.dir}
  const requests=[]
  t.mock.method(performance,'now',()=>60)
  t.mock.method(globalThis,'fetch',async(_url,{body})=>{
    requests.push(JSON.parse(body))
    if(requests.length===1)throw new Error('lost reply')
    return Response.json({state:{phase:'hunt',round:1,players:[]}})
  })
  const packet={type:'sync',seq:2,commands:[jump,legacy]}
  await exchange(packet,25)
  clearTimeout(room.timer)
  room.send(walk)
  await exchange(packet,25,1)
  assert.deepEqual(requests,[packet,packet])
  assert.equal(room.state.localInput,undefined)
  assert.equal(room.state.localInputAt,60)
  assert.deepEqual(room.input,walk)
  await exchange({type:'sync',seq:3,commands:[still,legacy,jump,{type:'skin',shape:0}]},50)
  assert.deepEqual(room.state.localInput,jump)
  await exchange({type:'sync',seq:4,commands:[walk]},75)
  assert.deepEqual(room.state.localInput,walk)
})

test('cloud placement: a lost reply cannot trigger a second jump after landing',async t=>{
  const game=new Game('123456')
  game.join('a','A')
  game.join('b','B')
  game.start(0)
  const id=game.humans.find(p=>p.role==='hider').id
  const {room,send,sync,exchange}=client(t,game.snapshot(id,0))
  const {Match}=await import('../public/match.mjs')
  let now=0
  t.mock.method(performance,'now',()=>now)
  t.mock.method(globalThis,'fetch',async()=>{
    const state=game.snapshot(id,now)
    now+=40
    return Response.json({state})
  })
  send(ceiling,jump)
  const packet=sync()
  for(const cmd of packet.commands)assert.equal(game.command(id,cmd,0),'')
  // First execution on a retry still needs to predict the requested jump.
  await exchange(packet,0,1)
  assert.equal(room.state.localInput.jump,true)
  for(let at=200;at<=1200;at+=200)game.tick(at)
  now=1200
  await exchange(packet,0,2)
  const me=room.state.players.find(p=>p.id===id)
  assert.equal(me.onGround,true)
  assert.equal(me.pin,undefined)
  assert.equal(room.state.localInputAt,1200)
  assert.equal(room.state.localInput.jump,false)
  assert.equal(packet.commands.at(-1).jump,true,'do not mutate a packet retained for retry')
  const match=Object.assign(Object.create(Match.prototype),{active:true,me,state:room.state,pending:[]})
  match.reconcile(room.state,me)
  assert.equal(match.local.player.y,me.y)
  assert.equal(match.local.player.onGround,true)
})

test('cloud placement: only input following the last drop survives, then a held movement is stopped once',t=>{
  const {send,sync}=client(t)
  const shape={type:'skin',shape:1}
  send(walk)
  assert.deepEqual(sync().commands,[walk])
  send(wall,jump,shape,ceiling,walk)
  assert.deepEqual(sync().commands,[still,wall,shape,ceiling,walk])
  assert.deepEqual(sync().commands,[still])
  assert.deepEqual(sync().commands,[])
})

test('cloud placement: the ten-action boundary cannot reorder or lose the post-drop jump',t=>{
  const {room,send,sync}=client(t)
  const skins=Array.from({length:9},(_,i)=>({type:'skin',shape:i-1}))
  send(...skins,wall,jump)
  assert.deepEqual(sync().commands,[...skins,wall])
  assert.deepEqual(room.input,jump)
  send(walk)
  assert.deepEqual(sync().commands,[{...walk,jump:true}])
  assert.deepEqual(sync().commands,[still])
})

test('cloud placement: large skins and private UTF-8 messages can split ahead of a pending drop',t=>{
  const {room,send,sync,warnings}=client(t)
  const paint={type:'skin',paint:'24bdda2CBA.abc1230'+'CBA'.repeat(894)}
  const text='🙂'.repeat(80)
  const chat={type:'chat',channel:'team',text,round:1}
  send(paint,chat,chat,chat,wall,jump)
  const first=sync()
  assert.equal(first.round,1)
  assert.ok(first.commands.every(c=>c.type!=='input'&&c.type!=='place'))
  assert.deepEqual(room.input,jump)
  const next=sync()
  assert.equal(next.round,1)
  assert.deepEqual([...first.commands,...next.commands],
    [paint,...Array(3).fill({type:'chat',channel:'team',channelText:text,round:1}),wall,jump])
  assert.deepEqual(warnings,[])
})

test('cloud placement: rematch clears old prediction and any input waiting behind a full packet',async t=>{
  const {room,send,sync,exchange}=client(t)
  send(...Array(9).fill({type:'skin',shape:0}),wall,jump)
  const packet=sync()
  t.mock.method(globalThis,'fetch',async()=>Response.json({state:{phase:'hide',round:2,players:[]}}))
  await exchange(packet)
  assert.equal(room.input,null)
  assert.equal(room.state.localInputAt,undefined)
  assert.deepEqual(sync().commands,[])
})

test('cloud placement: flush immediately and acknowledge only the included local drop, even after a retry',async t=>{
  const {room,sync,exchange,warnings}=client(t)
  const scheduled=[]
  room.schedule=delay=>scheduled.push(delay)
  const poll=sync()
  const first=room.send(wall)
  assert.equal(first,1)
  assert.deepEqual(scheduled,[0])
  const firstPacket=sync()
  const second=room.send(wall)
  const third=room.send(ceiling)
  assert.ok(third>second&&second>first)
  let warning
  t.mock.method(globalThis,'fetch',async(_url,{body})=>{
    assert.doesNotMatch(body,/placeSerial|localPlaceId|placementId/)
    return Response.json({warning,state:{phase:'hunt',round:1,players:[]}})
  })
  scheduled.length=0
  await exchange(poll)
  assert.equal(room.state.localPlaceId,undefined)
  assert.equal(scheduled.at(-1),0,'flush the queued drop on completion of the old poll')
  await exchange(firstPacket,10,1)
  assert.equal(room.state.localPlaceId,first)
  assert.equal(scheduled.at(-1),0)
  const rapid=sync()
  assert.deepEqual(rapid.commands,[wall,ceiling])
  warning='这里放不下，试试其他位置'
  await exchange(rapid)
  assert.equal(room.state.localPlaceId,third,'a rejection also ends prediction')
  assert.deepEqual(warnings,[warning])
  warning=null
  await exchange(sync())
  assert.equal(room.state.localPlaceId,undefined)
})
