import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {endpoint} from '../cloud/rooms.mjs'

const pages='https://sagihello.github.io'
const site='https://duomaomao-3d.rosyflour256.chatgpt.site'
const url=site+'/api/room'
const preflight=(origin=pages,method='POST',fields='content-type')=>new Request(url,{
  method:'OPTIONS',
  headers:{origin,'sec-fetch-site':'cross-site','access-control-request-method':method,'access-control-request-headers':fields}
})
const post=(body,headers={})=>new Request(url,{
  method:'POST',body,headers:{origin:pages,'sec-fetch-site':'cross-site','content-type':'application/json',...headers}
})

test('Pages: permit only POST preflights with JSON and no credentialed access',async()=>{
  const response=await endpoint(preflight())
  assert.equal(response.status,204)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),pages)
  assert.equal(response.headers.get('Access-Control-Allow-Methods'),'POST')
  assert.equal(response.headers.get('Access-Control-Allow-Headers'),'Content-Type')
  assert(!response.headers.has('Access-Control-Allow-Credentials'))
  assert.match(response.headers.get('Vary'),/Origin/)
  for(const req of [preflight(pages,'DELETE'),preflight(pages,'POST','authorization, content-type')]){
    const denied=await endpoint(req)
    assert.equal(denied.status,403)
    assert(!denied.headers.has('Access-Control-Allow-Methods'))
  }
})

test('Pages: reject other cross-site callers and make game errors readable to Pages',async()=>{
  for(const origin of ['null','http://sagihello.github.io','https://other.github.io',pages+'.example.org']){
    for(const req of [preflight(origin),post('{}',{origin}),post('{}',{origin,'sec-fetch-site':'same-site'})]){
      const denied=await endpoint(req)
      assert.equal(denied.status,403)
      assert(!denied.headers.has('Access-Control-Allow-Origin'))
    }
  }
  const unknown=post('{}')
  unknown.headers.delete('origin')
  assert.equal((await endpoint(unknown)).status,403)
  const cases=[
    [post('{'),400],
    [post(' '.repeat(4097)),413],
    [post('{}',{'Content-Type':'text/plain'}),415],
    [post('{"type":"create","name":"甲"}',{'Content-Type':'text/plain'}),415],
    [post('{"type":"sync"}',{'Content-Type':'text/plain'}),415],
    [post('{"type":"leave"}',{'Content-Type':'text/plain',origin:site,'sec-fetch-site':'same-origin'}),415],
    [post('{"type":"leave"}',{'Content-Type':'text/plain',origin:'https://example.org'}),403],
    [post('{}',{'Content-Type':'application/json-patch+json'}),415],
    [post('{"type":"join","name":"好友","code":"000000"}'),200]
  ]
  for(const [req,status] of cases){
    const response=await endpoint(req,{})
    assert.equal(response.status,status)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),req.headers.get('origin')===pages?pages:null)
    assert(!response.headers.has('Access-Control-Allow-Credentials'))
    assert.ok((await response.json()).error)
  }
})

test('Pages: a public site player can join the room created by a Pages player',async t=>{
  const sql=new DatabaseSync(':memory:')
  t.after(()=>sql.close())
  sql.exec(readFileSync(new URL('../drizzle/0000_rooms.sql',import.meta.url),'utf8'))
  const jobs=[]
  const ctx={waitUntil:p=>jobs.push(p)}
  const DB={prepare:q=>({bind:(...args)=>({
    first:async()=>sql.prepare(q).get(...args),
    run:async()=>sql.prepare(q).run(...args)
  })})}
  const create=await endpoint(post('{"type":"create","name":"房主"}'),{DB},ctx)
  assert.equal(create.headers.get('Access-Control-Allow-Origin'),pages)
  const host=await create.json()
  const code=host.state.code
  const header={origin:site,'sec-fetch-site':'same-origin','content-type':'application/json; charset=utf-8'}
  const join=await endpoint(post(JSON.stringify({type:'join',name:'朋友',code}),header),{DB},ctx)
  assert(!join.headers.has('Access-Control-Allow-Origin'))
  const guest=await join.json()
  assert.equal(guest.state.players.length,2)
  assert.equal(guest.state.host,host.state.id)
  const start=await endpoint(post(JSON.stringify({type:'sync',code,token:host.token,seq:1,commands:[{type:'start'}]})),{DB},ctx)
  assert.equal((await start.json()).state.phase,'hide')
  const leave=token=>endpoint(post(JSON.stringify({type:'leave',code,token}),{'content-type':'text/plain;charset=UTF-8'}),{DB},ctx)
  assert.ok((await (await leave(undefined)).json()).error)
  assert.ok((await (await leave('0'.repeat(32))).json()).error)
  const left=await leave(host.token)
  assert.equal(left.headers.get('Access-Control-Allow-Origin'),pages)
  assert.deepEqual(await left.json(),{left:true})
  const poll=await endpoint(post(JSON.stringify({type:'sync',code,token:guest.token,seq:1,commands:[]}),header),{DB},ctx)
  const {state}=await poll.json()
  assert.equal(state.phase,'end')
  assert.equal(state.endReason,'leave')
  assert.equal(state.host,guest.state.id)
  assert.equal(state.players.length,1)
  await Promise.all(jobs)
})

test('Pages: closing a tab sends a single preflight-free keepalive request',async t=>{
  const previous={location:globalThis.location,document:globalThis.document}
  t.after(()=>{for(const [name,value] of Object.entries(previous)){
    if(value===undefined)delete globalThis[name]
    else globalThis[name]=value
  }})
  globalThis.location=new URL(pages+'/DuoMaoMao/')
  globalThis.document=new EventTarget()
  const {CloudRoom}=await import('../public/cloud.mjs?pages-leave')
  const requests=[]
  t.mock.method(globalThis,'fetch',async (endpoint,options)=>{
    requests.push(new Request(endpoint,options))
    return Response.json({left:true})
  })
  const session={token:'f'.repeat(32),code:'123456'}
  const room=new CloudRoom()
  room.session=session
  room.close()
  room.close()
  assert.equal(requests.length,1)
  const [req]=requests
  assert.equal(req.url,url)
  assert.equal(req.keepalive,true)
  assert.equal(req.credentials,'omit')
  assert.equal(req.method,'POST')
  assert.deepEqual([...req.headers.keys()],['content-type'])
  assert.match(req.headers.get('content-type'),/^text\/plain/)
  assert.deepEqual(await req.json(),{type:'leave',...session})
})

test('Pages: pagehide uses a text beacon once and falls back only if not queued',async t=>{
  const saved=['location','document','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])
  t.after(()=>{for(const [k,d] of saved){
    if(d)Object.defineProperty(globalThis,k,d)
    else delete globalThis[k]
  }})
  globalThis.location=new URL(pages+'/DuoMaoMao/')
  globalThis.document=new EventTarget()
  const {CloudRoom}=await import('../public/cloud.mjs?pages-teardown')
  const fallback=[]
  t.mock.method(globalThis,'fetch',async (endpoint,options)=>fallback.push(new Request(endpoint,options)))
  const beacons=[]
  const session={token:'d'.repeat(32),code:'123456'}
  for(const accepted of [true,false]){
    const value={sendBeacon(endpoint,body){beacons.push([endpoint,JSON.parse(body)]);return accepted}}
    Object.defineProperty(globalThis,'navigator',{configurable:true,value})
    const room=new CloudRoom()
    room.session=session
    room.close(true)
    room.close(true)
    assert.equal(fallback.length,accepted?0:1)
  }
  assert.equal(beacons.length,2)
  for(const beacon of beacons)assert.deepEqual(beacon,[url,{type:'leave',...session}])
  assert.equal(fallback[0].keepalive,true)
  assert.deepEqual(await fallback[0].json(),{type:'leave',...session})
})
