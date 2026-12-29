import test from 'node:test'
import assert from 'node:assert/strict'
import {CloudRoom} from '../public/cloud.mjs'

function setup(t,phase){
  const previous=globalThis.document
  globalThis.document=new EventTarget()
  const warnings=[]
  const room=new CloudRoom(()=>{},msg=>warnings.push(msg),assert.fail)
  room.state={phase}
  room.schedule=()=>{}
  t.after(()=>{
    room.close()
    if(previous===undefined)delete globalThis.document
    else globalThis.document=previous
  })
  return {room,warnings}
}

for(const [phase,type,next] of [['lobby','start','hide'],['end','start','hide'],['end','lobby','lobby']]){
  test('cloud controls: double click '+phase+' → '+next+' is sent once',async t=>{
    const {room,warnings}=setup(t,phase)
    const click=()=>room.send({type})
    const packets=[]
    t.mock.method(globalThis,'fetch',async (_,options)=>{
      packets.push(JSON.parse(options.body))
      return Response.json({state:{phase:packets.length===1?phase:next,players:[]}})
    })
    const poll=room.exchange({type:'sync',commands:[]})
    click()
    click()
    await poll
    click()
    assert.deepEqual(room.commands,[{type}])
    const request=room.exchange({type:'sync',commands:room.commands.splice(0)})
    click()
    await request
    click()
    assert.deepEqual(room.commands,[])
    assert.equal(room.state.phase,next)
    assert.deepEqual(packets.flatMap(p=>p.commands),[{type}])
    assert.deepEqual(warnings,[])
  })
}

test('cloud controls: retries keep the guard until a real warning lets the host try again',async t=>{
  const {room,warnings}=setup(t,'lobby')
  const start={type:'start'}
  let calls=0
  t.mock.method(globalThis,'fetch',async ()=>{
    if(!calls++)throw Error('offline')
    return Response.json({state:{phase:'lobby'},warning:'至少需要 2 人'})
  })
  room.send(start)
  const packet={type:'sync',seq:1,commands:room.commands.splice(0)}
  await room.exchange(packet)
  clearTimeout(room.timer)
  room.send(start)
  assert.deepEqual(room.commands,[])
  await room.exchange(packet,performance.now(),1)
  assert.deepEqual(warnings,['至少需要 2 人'])
  room.send(start)
  assert.deepEqual(room.commands,[start])
})
