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
    [post('{}',{'Content-Type':'application/json-patch+json'}),415],
    [post('{"type":"join","name":"好友","code":"000000"}'),200]
  ]
  for(const [req,status] of cases){
    const response=await endpoint(req,{})
    assert.equal(response.status,status)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),pages)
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
  await Promise.all(jobs)
})
