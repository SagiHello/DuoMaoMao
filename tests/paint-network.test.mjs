import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {Game,HIDE_MS,packGame,unpackGame} from '../public/engine.mjs'
import {CloudRoom} from '../public/cloud.mjs'
import {endpoint,roomRequest} from '../cloud/rooms.mjs'

const paint='24bdda2CBAIgR'
const longPaint='24bdda2CBA.abc1230'+'CBA'.repeat(894)
const skin={type:'skin',color:'#facade',paint}
const body=(state,id)=>state.players.find(p=>p.id===id)
const ack=state=>Object.fromEntries(state.players.filter(p=>p.paint).map(p=>[p.id,p.paintRev]))

test('paint: validate an entire skin before changing the pose, base color or drawing',()=>{
  const g=new Game('123456')
  for(const id of ['a','b','c'])g.join(id,id)
  g.start(0)
  const p=g.humans.find(p=>p.role==='hider')
  const hunter=g.humans.find(p=>p.role==='hunter')
  const send=fields=>g.command(p.id,{type:'skin',...fields},0)
  assert.equal(send({...skin,shape:0}),'')
  const before=structuredClone(p)
  for(const bad of [null,1,{},[paint],paint+'.','ff44004AAA','ffffff3___','<img>',longPaint+'AAA']){
    assert.ok(send({shape:1,color:'#abcdef',paint:bad}))
    assert.deepEqual(p,before)
  }
  assert.ok(send({shape:1,color:'red',paint:''}))
  assert.ok(send({shape:99,color:'#abc123',paint:longPaint}))
  assert.deepEqual(p,before)
  g.boxes=[{x0:-10,x1:10,y0:0,y1:5,z0:-8,z1:8}]
  assert.ok(send({shape:-1,color:'#ffffff',paint:''}))
  assert.deepEqual(p,before)
  g.boxes=[]
  assert.ok(g.command(hunter.id,skin,0))
  assert.equal('paint' in hunter,false)
  p.hp=0
  send({paint:'',hp:2,color:'#ffffff'})
  assert.deepEqual(p,{...before,hp:0})
})

test('paint: pose and color edits retain strokes, blind snapshots hide them and a new round clears them',()=>{
  const g=new Game('123456')
  for(const id of ['a','b','c'])g.join(id,id)
  g.start(0)
  const [p,friend]=g.humans.filter(p=>p.role==='hider')
  const hunter=g.humans.find(p=>p.role==='hunter')
  const send=fields=>g.command(p.id,{type:'skin',...fields},0)
  assert.equal(send(skin),'')
  assert.equal(send({shape:1}),'')
  assert.equal(send({color:'#ffffff'}),'')
  assert.equal(body(g.snapshot(friend.id,0),p.id).paint,paint)
  const hidden=body(g.snapshot(hunter.id,0),p.id)
  assert.equal('paint' in hidden,false)
  assert.equal(hidden.shape,-1)
  const restored=unpackGame(JSON.parse(JSON.stringify(packGame(g))))
  restored.tick(HIDE_MS)
  assert.equal(body(restored.snapshot(hunter.id,HIDE_MS),p.id).paint,paint)
  assert.equal(restored.command(p.id,{...skin,paint:''},HIDE_MS),'')
  assert.equal('paint' in restored.players.get(p.id),false)
  assert.equal(restored.players.get(p.id).color,skin.color)
  g.finish('hider')
  g.start(HIDE_MS)
  assert.ok(g.humans.every(q=>!('paint' in q)&&q.color==='#ffffff'))
})

async function simulation(t,count=3){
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
    return reply
  }
  const host=await call({type:'create',name:'甲'})
  const {code}=host.state
  const group=[host]
  while(group.length<count)group.push(await call({type:'join',name:'玩家'+group.length,code}))
  const sync=(u,seq,commands=[],paintAck={},at=seq*10)=>call({type:'sync',code,token:u.token,seq,commands,paintAck},at)
  const {state}=await sync(host,1,[{type:'start'}])
  const roles=role=>group.filter(u=>body(state,u.state.id).role===role)
  const read=()=>sql.prepare('SELECT snapshot,inbox FROM rooms').get()
  return {code,call,sync,read,hiders:roles('hider'),hunters:roles('hunter')}
}

test('paint: six large drawings are acknowledged independently after visibility filtering',async t=>{
  const {sync,hiders,hunters}=await simulation(t,8)
  assert.equal(longPaint.length,2700)
  const [a,b]=hiders,id=a.state.id
  await Promise.all(hiders.map(async(u,i)=>{
    const cmd={...skin,paint:i+longPaint.slice(1),id:b.state.id,role:'hunter',paintRev:300,x:99}
    const {state,warning}=await sync(u,2,[cmd])
    assert.equal(warning,undefined)
    const own=body(state,u.state.id)
    assert.equal(own.paint,cmd.paint)
    assert.notEqual(own.paintRev,cmd.paintRev)
    assert.notEqual(own.x,cmd.x)
  }))
  const full=(await sync(b,3)).state
  const cursor=ack(full)
  assert.equal(Object.keys(cursor).length,6)
  assert.ok(full.players.filter(p=>p.paint).every(p=>p.paint.length===longPaint.length))
  const small=(await sync(b,4,[],cursor)).state
  assert.ok(small.players.every(p=>!('paint' in p)))
  assert.equal(body(small,id).paintRev,cursor[id])
  assert.ok(JSON.stringify(full).length-JSON.stringify(small).length>16000)
  for(const u of hunters){
    const response=await sync(u,5,[{...skin,id,role:'hider'}],cursor)
    assert.ok(response.warning)
    assert.ok(response.state.players.every(p=>!('paint' in p)&&!('paintRev' in p)))
    assert.ok(!JSON.stringify(response).includes(skin.color))
  }
  const legacy=(await sync(b,6,[],null)).state
  assert.equal(body(legacy,id).paint,body(full,id).paint)
  const rejected=await sync(a,7,[{...skin,paint:null,color:'#ffff00'}],cursor)
  assert.ok(rejected.warning)
  assert.equal(body(rejected.state,id).color,skin.color)
  assert.equal(body(rejected.state,id).paintRev,cursor[id])
  const cleared=await sync(a,8,[{...skin,paint:''}],cursor)
  assert.equal('paintRev' in body(cleared.state,id),false)
  assert.equal('paint' in body(cleared.state,id),false)
  await sync(a,9,[skin],cursor)
  const missedClear=(await sync(b,10,[],cursor,200)).state
  assert.equal(body(missedClear,id).paint,paint)
  assert.notEqual(body(missedClear,id).paintRev,cursor[id])
  assert.equal(missedClear.players.filter(p=>p.paint).length,1)
  const cold=(await sync(b,11)).state
  assert.equal(cold.players.filter(p=>p.paint).length,6)
  assert.equal(body(cold,id).paint,paint)
  for(let at=12000;at<HIDE_MS;at+=12000){
    for(const u of [...hiders,...hunters])await sync(u,at,[],{},at)
  }
  const visible=(await sync(hunters[0],HIDE_MS,[],{},HIDE_MS+10)).state
  assert.equal(visible.phase,'hunt')
  assert.equal(visible.players.filter(p=>p.paint).length,6)
  assert.equal(body(visible,id).paint,paint)
})

test('paint: concurrent edits are checkpointed before an old worker can replay only the base colors',async t=>{
  const {sync,read,call,code,hiders:[a,b]}=await simulation(t)
  await Promise.all([sync(a,2,[skin]),sync(b,2,[{...skin,paint:longPaint}])])
  const {snapshot,inbox}=read()
  assert.equal(inbox,'')
  const {game}=JSON.parse(snapshot)
  assert.equal(body(game,a.state.id).paint,paint)
  assert.equal(body(game,b.state.id).paint,longPaint)
  const peer=await sync(b,3)
  assert.equal(body(peer.state,a.state.id).paint,paint)
  assert.equal(body(peer.state,b.state.id).paint,longPaint)
  const late=await call({type:'sync',code,token:a.token,seq:4,round:peer.state.round-1,
    commands:[{...skin,color:'#ffffff',paint:''}]},40)
  assert.match(late.warning,/回合/)
  assert.equal(body(late.state,a.state.id).paint,paint)
  assert.equal(body(late.state,a.state.id).color,skin.color)
  assert.equal(read().inbox,'')
})

function client(t,state,notify=assert.fail){
  const before=globalThis.document
  globalThis.document=new EventTarget()
  const room=new CloudRoom(()=>{},notify,assert.fail)
  room.state=state
  room.schedule=()=>{}
  t.after(()=>{
    room.session=null
    room.close()
    if(before===undefined)delete globalThis.document
    else globalThis.document=before
  })
  return room
}

test('paint: a lost reply replays one sequence, reconstructs subsequent snapshots and refills a cold client',async t=>{
  const {call,code,sync,hiders:[u]}=await simulation(t)
  const initial=(await sync(u,2)).state
  const room=client(t,initial)
  room.seq=2
  room.session={code,token:u.token}
  const requests=[],responses=[]
  t.mock.method(globalThis,'fetch',async(_url,opts)=>{
    const packet=JSON.parse(opts.body)
    requests.push(packet)
    const data=await call(packet,requests.length*200)
    responses.push(data)
    if(requests.length===1)throw Error('lost response')
    return Response.json(data)
  })
  let pending
  const exchange=room.exchange.bind(room)
  room.exchange=(...args)=>pending=exchange(...args)
  room.send(skin)
  room.sync()
  await pending
  clearTimeout(room.timer)
  room.send({type:'skin',shape:1})
  await exchange(requests[0],performance.now(),1)
  const id=initial.id
  const own=()=>body(room.state,id)
  assert.deepEqual(requests[0],requests[1])
  assert.equal(requests[0].round,initial.round)
  assert.equal(own().paint,paint)
  assert.equal(own().paintRev,body(responses[0].state,id).paintRev)
  room.sync()
  await pending
  assert.equal(requests[2].paintAck[id],own().paintRev)
  assert.equal('paint' in body(responses[2].state,id),false)
  assert.equal(own().shape,1)
  assert.equal(own().paint,paint)
  delete own().paint
  room.sync()
  await pending
  assert.deepEqual(requests[3].paintAck,{})
  assert.equal(own().paint,paint)
  room.send({...skin,paint:''})
  room.sync()
  await pending
  assert.equal('paint' in own(),false)
  assert.equal('paintRev' in own(),false)
})

test('paint: an old full snapshot overrides cached paint, and missing the result screen drops stale actions',async t=>{
  const state={code:'123456',id:'a',phase:'hunt',round:1,players:[{id:'a',paint,paintRev:1}]}
  const room=client(t,state)
  const next={...state,players:[{id:'a',paint:longPaint}]}
  t.mock.method(globalThis,'fetch',async()=>Response.json({state:next}))
  await room.exchange({type:'sync',commands:[]})
  assert.equal(body(room.state,'a').paint,longPaint)
  assert.equal('paintRev' in body(room.state,'a'),false)
  room.state=state
  Object.assign(next,{phase:'hide',round:2,players:[{id:'a',role:'hunter'},{id:'b',role:'hider'}]})
  const pending=room.exchange({type:'sync',commands:[]})
  room.send(skin)
  room.send({type:'input',forward:1})
  room.send({type:'chat',text:'再来一局'})
  await pending
  assert.equal(room.input,null)
  assert.deepEqual(room.commands,[{type:'chat',text:'再来一局'}])
  assert.ok(room.state.players.every(p=>!('paint' in p)))
})

test('paint: split queued skins, movement and Unicode chat by UTF-8 bytes without reordering or losing input',t=>{
  const players=Array.from({length:6},(_,i)=>({id:'p'+String(i).padStart(16,'0'),paint,paintRev:123}))
  const room=client(t,{phase:'hunt',round:1,players})
  room.session={token:'1'.repeat(32),code:'123456'}
  const packets=[]
  room.exchange=p=>packets.push(p)
  const chat=Array.from({length:10},(_,i)=>({type:'chat',channel:'team',round:1,text:i+'🙂'.repeat(79)}))
  const queue=[{...skin,paint:longPaint},...chat,{...skin,paint:longPaint},{type:'skin',shape:3}]
  for(const cmd of queue)room.send(cmd)
  room.send({type:'input',forward:1,jump:true})
  room.send({type:'input',right:1})
  while(room.commands.length&&packets.length<10)room.sync()
  assert.equal(room.commands.length,0)
  assert.ok(packets.length>=3)
  assert.deepEqual(packets[0].commands[0],{type:'input',right:1,jump:true})
  assert.equal(packets[1].commands[0].right,0)
  assert.equal(packets[1].commands[0].jump,false)
  for(const p of packets){
    assert.ok(Buffer.byteLength(JSON.stringify(p))<=4096)
    assert.ok(p.commands.length<=10)
    assert.deepEqual(p.paintAck,ack({players}))
  }
  assert.deepEqual(packets.flatMap(p=>p.commands).filter(c=>c.type!=='input'),
    queue.map(c=>c.type==='chat'?{type:'chat',channel:'team',round:1,channelText:c.text}:c))
})

test('paint: oversize requests cannot stall the queue or bypass the server byte limit',async t=>{
  const warnings=[]
  const room=client(t,{phase:'hunt'},msg=>warnings.push(msg))
  let packet
  room.exchange=p=>{packet=p}
  room.send({...skin,paint:'你'.repeat(1600)})
  room.send(skin)
  room.sync()
  assert.deepEqual(packet.commands,[skin])
  assert.equal(warnings.length,1)
  const body=JSON.stringify({...skin,paint:'你'.repeat(1600)})
  assert.ok(body.length<4096)
  const request=new Request('https://example.org/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body})
  assert.equal((await endpoint(request)).status,413)
})
