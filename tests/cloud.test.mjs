import {aim} from './aim.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {roomRequest} from '../cloud/rooms.mjs'
import {CloudRoom} from '../public/cloud.mjs'

function simulate(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(readFileSync(new URL('../drizzle/0000_rooms.sql',import.meta.url),'utf8'))
 const pending=[]
 const ctx={waitUntil:p=>pending.push(p)}
 const db={prepare:q=>({bind:(...args)=>({
    first:async()=>sql.prepare(q).get(...args),
    run:async()=>sql.prepare(q).run(...args)
 })})}
 const call=async (data,at=0)=>{
   const reply=await roomRequest(db,ctx,data,at)
   await Promise.all(pending.splice(0))
   return reply
 }
 return {sql,call,db,ctx}
}

test('cloud: placement persists for teammates, stays hidden from hunters and ignores client positions',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'甲'}),{code}=host.state
 const group=[host]
 for(const name of ['乙','丙'])group.push(await call({type:'join',code,name}))
 const sync=(u,seq,commands=[])=>call({type:'sync',code,token:u.token,seq,commands},seq*250)
 const {state}=await sync(host,1,[{type:'start'}])
 const byRole=role=>group.filter(u=>state.players.some(p=>p.id===u.state.id&&p.role===role))
 const [a,b]=byRole('hider'),[hunter]=byRole('hunter')
 const body=r=>r.state.players.find(p=>p.id===a.state.id)
 const ray={type:'place',eye:{x:0,y:2,z:4.5},dir:{x:0,y:1,z:0},x:15,y:-1,z:23}
 const placed=await sync(a,2,[{type:'skin',shape:0},ray])
 assert.equal(placed.warning,undefined)
 const p=body(placed)
 assert.equal(p.pin,'y-')
 assert.ok(p.y>4.9&&p.y<5)
 assert.deepEqual([p.x,p.z],[0,4.5])
 assert.deepEqual(body(await sync(b,3)),p)
 assert.equal(body(await sync(hunter,4)).pin,undefined)
 const invalid=await sync(a,5,[{...ray,dir:{x:0,y:5,z:0}}])
 assert.ok(invalid.warning)
 assert.deepEqual(body(invalid),p)
})

test('cloud: chat follows room membership, retries, compaction and acknowledgements',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'甲'}),{code}=host.state
 const send=(member,seq,chatAfter,commands=[],at=seq*1000)=>call({
   type:'sync',code:member.state.code,token:member.token,seq,chatAfter,commands
 },at)
 assert.deepEqual(host.state.chat,[])
 await send(host,1,0,[{type:'chat',text:'此前的消息'}])
 const guest=await call({type:'join',code,name:'乙'},1100)
 assert.deepEqual(guest.state.chat,[])
 const batch=[{type:'chat',text:'你好🙂',from:'伪造',name:'其他人'}]
 const posted=await send(host,2,1,batch)
 assert.deepEqual(posted.state.chat,[{id:2,from:host.state.id,name:'甲',text:'你好🙂'}])
 assert.deepEqual((await send(host,2,1,batch,2500)).state.chat,posted.state.chat)
 assert.equal((await send(host,3,2)).state.chat,undefined)
 assert.deepEqual((await send(guest,1,0)).state.chat,posted.state.chat)
 const bad=await send(guest,2,2,[{type:'chat',text:null}])
 assert.ok(bad.warning)
 assert.ok(!bad.error)
 const reply=await send(guest,3,2,[{type:'chat',text:'谢谢'}])
 assert.equal(reply.state.chat[0].id,3)
 assert.equal((await send(host,4,undefined)).state.chat,undefined,'legacy clients do not poll chat')
 assert.deepEqual((await send(host,5,2)).state.chat,reply.state.chat)
 const other=await call({type:'create',name:'丙'},5100)
 assert.equal((await send(other,1,0)).state.chat,undefined)
 const wrong=await call({type:'sync',code,token:other.token,seq:2,chatAfter:0,commands:batch},5500)
 assert.ok(wrong.error)
 assert.equal((await send(host,6,3)).state.chat,undefined)
})

test('cloud client: acknowledge delivered messages and keep pending chat through game end',async t=>{
 const before=globalThis.document
 t.after(()=>{if(before===undefined)delete globalThis.document;else globalThis.document=before})
 globalThis.document=new EventTarget()
 const next={phase:'end',chatVersion:2,chat:[{id:42,name:'某人',from:'other',text:'再来'}]}
 const room=new CloudRoom(()=>{},assert.fail,assert.fail)
 room.state={phase:'hunt'}
 room.schedule=delay=>assert.equal(delay,0)
 t.mock.method(globalThis,'fetch',async()=>Response.json({state:next}))
 const pending=room.exchange({type:'sync',seq:1,chatAfter:0,commands:[]})
 room.send({type:'shoot'})
 room.send({type:'chat',text:'好'})
 await pending
 let packet
 room.exchange=msg=>{packet=msg}
 room.sync()
 assert.equal(packet.chatAfter,42)
 assert.equal(packet.chatVersion,2)
 assert.deepEqual(packet.commands,[{type:'chat',text:'好'}])
 for(const channel of ['team','dead']){
   room.send({type:'chat',channel,text:'受限'})
   room.sync()
   assert.deepEqual(packet.commands,[{type:'chat',channel,channelText:'受限'}])
 }
 room.close()
})

test('cloud: team messages stay private after retries, polling and checkpoint compaction',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'甲'}),{code}=host.state
 assert.equal(host.state.chatVersion,2)
 const group=[host]
 for(const name of ['乙','丙','丁'])group.push(await call({type:'join',code,name}))
 const sync=(u,seq,at,commands=[],chatVersion=2,chatAfter=0)=>call({
   type:'sync',token:u.token,code,seq,chatVersion,chatAfter,commands
 },at)
 const {state}=await sync(host,1,200,[{type:'start'}])
 const byRole=role=>group.filter(u=>state.players.some(p=>p.id===u.state.id&&p.role===role))
 const [a,b,c]=byRole('hider'),[enemy]=byRole('hunter')
 const cmd={type:'chat',channel:'team',channelText:'仅火柴人',round:state.round,role:'hunter',audience:[enemy.state.id]}
 const posted=await sync(a,2,400,[cmd])
 const saved=JSON.parse(sql.prepare('SELECT snapshot FROM rooms WHERE code=?').get(code).snapshot)
 assert.deepEqual(saved.game.chat,[{id:1,channel:'cursor'}],'legacy room broadcasts have only a cursor, no private text or metadata')
 assert.equal(saved.messages[0].text,'仅火柴人')
 await sync(a,3,450,[cmd])
 const event=JSON.parse(sql.prepare('SELECT inbox FROM rooms WHERE code=?').get(code).inbox)
 assert.equal(event.commands[0].text,undefined,'legacy replay cannot rebroadcast private text')
 assert.deepEqual(posted.state.chat,[{id:1,channel:'team',from:a.state.id,name:state.players.find(p=>p.id===a.state.id).name,text:'仅火柴人'}])
 assert.deepEqual((await sync(a,2,1300,[cmd])).state.chat,posted.state.chat)
 assert.equal((await sync(c,2,1400,[],1)).state.chat,undefined,'an old UI cannot represent team scope')
 assert.deepEqual((await sync(b,2,1500)).state.chat,posted.state.chat)
 assert.ok(!JSON.stringify(await sync(enemy,2,1700,[],2,-1)).includes('仅火柴人'))
 assert.match((await sync(a,4,1800,[{...cmd,round:0}])).warning,/回合/)
 assert.match((await sync(b,3,1900,[{...cmd,channel:'dead',hp:0}])).warning,/频道/)
 assert.equal((await sync(b,4,2000,[],2,1)).state.chat,undefined)
 // An already-eliminated member sends a legacy packet without a channel.
 // Simulate the kill in a compacted checkpoint, independent of map geometry.
 const snapshot=JSON.parse(sql.prepare('SELECT snapshot FROM rooms WHERE code=?').get(code).snapshot)
 for(const p of snapshot.game.players)if([a.state.id,b.state.id].includes(p.id))p.hp=0
 snapshot.game.phase='hunt'
 sql.prepare('UPDATE rooms SET snapshot=? WHERE code=?').run(JSON.stringify(snapshot),code)
 const dropped=await sync(b,5,2400,[{...cmd,channel:'all',hp:2}])
 assert.match(dropped.warning,/淘汰/)
 const legacy=await sync(a,5,2600,[{type:'chat',text:'淘汰后发言'}],1)
 assert.deepEqual(legacy.state.chat.map(m=>m.text),['淘汰后发言'])
 const watch=await sync(b,6,2800)
 assert.deepEqual(watch.state.chat.map(m=>m.channel),['dead'])
 for(const u of [c,enemy])assert.ok(!JSON.stringify(await sync(u,3,3000)).includes('淘汰后发言'))
})

test('cloud: chat cursors keep advancing if a legacy server drops the scoped log',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'甲'}),{code}=host.state
 const post=(seq,chatAfter)=>call({type:'sync',token:host.token,code,seq,chatAfter,chatVersion:2,
   commands:[{type:'chat',text:'消息'+seq,channel:'all'}]},seq*1000)
 const first=(await post(1,0)).state.chat[0]
 const saved=JSON.parse(sql.prepare('SELECT snapshot FROM rooms WHERE code=?').get(code).snapshot)
 delete saved.messages
 saved.game.chat=[]
 sql.prepare('UPDATE rooms SET snapshot=? WHERE code=?').run(JSON.stringify(saved),code)
 const next=(await post(2,first.id)).state.chat
 assert.deepEqual(next.map(m=>[m.id,m.text]),[[first.id+1,'消息2']])
})

test('cloud: a public-only worker can replay the inbox and continue a compacted conversation',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const a=await call({type:'create',name:'甲'}),{code}=a.state
 const b=await call({type:'join',code,name:'乙'})
 const sync=(u,seq,chatAfter,at,text)=>call({type:'sync',code,token:u.token,seq,chatAfter,chatVersion:2,
   commands:text?[{type:'chat',channel:'all',round:0,text}]:[]},at)
 const read=()=>sql.prepare('SELECT snapshot,inbox FROM rooms').get()
 const save=s=>sql.prepare('UPDATE rooms SET snapshot=?,inbox=?').run(JSON.stringify(s),'')
 const first=await sync(a,1,0,30,'第一条')
 const {snapshot,inbox}=read()
 const old=JSON.parse(snapshot)
 // 1.1 replays only cmd.text, numbers from game.chat and discards messages.
 const [{text}]=JSON.parse(inbox).commands
 assert.equal(text,'第一条')
 delete old.messages
 old.game.chat=[{id:1,from:a.state.id,name:'甲',text}]
 old.members[a.token].seq=1
 save(old)
 assert.deepEqual((await sync(b,1,0,300)).state.chat,first.state.chat)
 await sync(a,2,1,1100,'第二条')
 await sync(a,3,2,2100,'第三条')
 const checkpoint=JSON.parse(read().snapshot)
 const log=checkpoint.game.chat
 assert.deepEqual(log.map(m=>m.id),[1,2,3])
 assert.deepEqual(Object.keys(log[2]).sort(),['from','id','name','text'])
 delete checkpoint.messages
 log.push({id:log.at(-1).id+1,from:b.state.id,name:'乙',text:'旧服务发言'})
 save(checkpoint)
 for(const user of [a,b]){
   const reply=await sync(user,4,3,2400)
   assert.deepEqual(reply.state.chat,[{...log[3],channel:'all'}])
 }
 assert.equal((await sync(b,5,4,2500)).state.chat,undefined)
 assert.equal((await sync(a,5,4,3100,'下一条')).state.chat[0].id,5)
 const reset=JSON.parse(read().snapshot)
 delete reset.messages
 delete reset.game.scopedChat
 reset.game.chat=[{id:1,name:'乙',from:b.state.id,text:'旧版重编号'}]
 save(reset)
 assert.deepEqual((await sync(a,6,5,3400)).state.chat.map(m=>[m.id,m.text]),[[6,'旧版重编号']])
 assert.equal((await sync(a,7,6,3600)).state.chat,undefined)
})

test('cloud: a private tail preserves legacy numbering, membership and channel isolation',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'甲'}),{code}=host.state
 const group=[host]
 for(const name of ['乙','丙'])group.push(await call({type:'join',code,name}))
 const sync=(u,at,commands=[],chatAfter=0)=>call({type:'sync',token:u.token,code,seq:at,chatVersion:2,chatAfter,commands},at)
 const {state}=await sync(host,200,[{type:'start'}])
 const byRole=role=>group.filter(u=>state.players.some(p=>p.id===u.state.id&&p.role===role))
 const [a,b]=byRole('hider'),[enemy]=byRole('hunter')
 await sync(enemy,400,[{type:'chat',channel:'all',text:'全体'}])
 await sync(a,420,[{type:'chat',channel:'team',text:'只有队友能看'}])
 const {snapshot,inbox}=sql.prepare('SELECT snapshot,inbox FROM rooms').get()
 assert.equal(inbox,'','private sends are checkpointed before old workers can discard them')
 const old=JSON.parse(snapshot)
 const mirror=old.game.chat
 assert.equal(mirror[0].text,'全体')
 assert.deepEqual(mirror[1],{id:2,channel:'cursor'})
 assert.ok(!JSON.stringify(mirror).includes('只有队友能看'))
 mirror.push({id:mirror.at(-1).id+1,name:'甲',from:enemy.state.id,text:'继续'})
 delete old.messages
 sql.prepare('UPDATE rooms SET snapshot=?').run(JSON.stringify(old))
 assert.deepEqual((await sync(b,600)).state.chat.map(m=>m.text),['全体','只有队友能看','继续'])
 assert.deepEqual((await sync(enemy,800)).state.chat.map(m=>m.id),[1,3])
 assert.equal((await sync(b,1000,[],3)).state.chat,undefined)
})

test('cloud: simultaneous public sends revalidate after a competing append',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const a=await call({type:'create',name:'甲'}),{code}=a.state
 const b=await call({type:'join',code,name:'乙'})
 const post=(u,text)=>call({type:'sync',token:u.token,code,seq:1,chatAfter:0,chatVersion:2,
   commands:[{type:'chat',channel:'all',text}]},30)
 await Promise.all([post(a,'一'),post(b,'二')])
 const log=sql.prepare('SELECT inbox FROM rooms').get().inbox.trim().split('\n').map(s=>JSON.parse(s).commands[0])
 assert.deepEqual(log.map(c=>c.text).sort(),['一','二'])
 const {state}=await call({type:'sync',token:a.token,code,seq:2,chatAfter:0,chatVersion:2,commands:[]},300)
 assert.deepEqual(state.chat.map(m=>m.id),[1,2])
})

test('cloud client: refill a cleared chat instead of acknowledging an incompatible response',async t=>{
 const before=globalThis.document
 globalThis.document=new EventTarget()
 const room=new CloudRoom(()=>{},assert.fail,assert.fail)
 t.after(()=>{room.close();if(before===undefined)delete globalThis.document;else globalThis.document=before})
 room.state={phase:'lobby'}
 room.schedule=()=>{}
 room.chatAfter=3
 const next={phase:'lobby',chat:[{id:4,text:'未显示'}]}
 t.mock.method(globalThis,'fetch',async()=>Response.json({state:next}))
 await room.exchange({type:'sync',commands:[]})
 assert.equal(room.chatAfter,0)
 next.chatVersion=2
 await room.exchange({type:'sync',commands:[]})
 assert.equal(room.chatAfter,4)
})

test('cloud: 8 people, no credentials leak, synchronized role allocation and map, no early shot',async()=>{
 const {call}=simulate()
 const host=await call({type:'create',name:'房主',map:'gallery'})
 const {code}=host.state
 const states=[host]
 for(let i=1;i<8;i++)states.push(await call({type:'join',code,name:'玩家'+i}))
 assert.match((await call({type:'join',name:'9',code})).error,/满/)
 const sync=(i,seq,commands=[],at=0)=>call({type:'sync',code,token:states[i].token,seq,commands},at)
 const start=await sync(0,1,[{type:'start'}])
 assert.equal(start.state.players.length,8)
 assert.equal(start.state.players.filter(p=>p.role==='hunter').length,2)
 for(const [i,s] of states.entries()){
   const r=await sync(i,2,[{type:'shoot'}],50)
   assert.equal(r.state.map,'gallery')
   assert.equal(r.state.phase,'hide')
   assert.equal(r.state.shots.length,0)
   assert(!JSON.stringify(r).includes(s.token))
   assert.deepEqual(r.state.players.map(p=>p.role),start.state.players.map(p=>p.role))
 }
 const invalid=await call({type:'sync',token:'f'.repeat(32),seq:999,commands:[],code})
 assert.ok(invalid.error)
 const leave=await call({type:'leave',code,token:host.token},100)
 assert.equal(leave.left,true)
 assert.equal((await sync(1,3,[],100)).state.host,states[1].state.id)
})
test('cloud: movement, lock, sequential shots, idempotent retry, rematch and cleanup',async()=>{
 const {call,sql}=simulate()
 const a=await call({type:'create',name:'甲'}),{code}=a.state
 const b=await call({type:'join',code,name:'乙'})
 const sync=(client,seq,commands,at)=>call({type:'sync',code,token:client.token,seq,commands},at)
 const s=await sync(a,1,[{type:'start'}],100)
 const [hunter,hider]=s.state.players.find(p=>p.id===a.state.id).role==='hunter'?[a,b]:[b,a]
 let seq=2
 for(let t=200;t<120100;t+=10000){
   await sync(hider,seq,[],t)
   await sync(hunter,seq++,[],t)
 }
 const pose=(await sync(hider,seq++,[],120098)).state.players
 const shoot=[aim(pose.find(p=>p.role==='hunter'),pose.find(p=>p.role==='hider'))]
 const blocked=await sync(hunter,seq++,shoot,120099)
 assert.equal(blocked.state.phase,'hide')
 assert.equal(blocked.state.shots.length,0)
 const hit=await sync(hunter,seq,shoot,120100)
 assert.equal(hit.state.phase,'hunt')
 assert.equal(hit.state.shots.length,1)
 assert.equal(hit.state.players.find(p=>p.role==='hider').hp,1)
 const again=await sync(hunter,seq,shoot,120500)
 assert.equal(again.state.phase,'hunt')
 const win=await sync(hunter,++seq,shoot,120600)
 assert.equal(win.state.winner,'hunter')
 assert.equal(win.state.endReason,'')
 assert.equal((await sync(a,++seq,[{type:'lobby'}],120700)).state.phase,'lobby')
 for(const p of [a,b])await call({type:'leave',code,token:p.token},120800)
 assert.equal(sql.prepare('SELECT count(*) AS n FROM rooms').get().n,0)
})
test('cloud: lost hunter times out in play, takeover and end reason survive compaction until rematch',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const a=await call({type:'create',name:'甲'}),{code}=a.state
 const b=await call({type:'join',code,name:'乙'})
 const sync=(client,at,commands=[])=>call({type:'sync',code,token:client.token,seq:at+1,commands},at)
 const {state}=await sync(a,0,[{type:'start'}])
 const [hunter,hider]=state.players.find(p=>p.id===a.state.id).role==='hunter'?[a,b]:[b,a]
 assert.equal((await sync(hider,14999)).state.phase,'hide')
 const end=(await sync(hider,15001)).state
 assert.equal(end.phase,'end')
 assert.equal(end.winner,'hider')
 assert.equal(end.endReason,'disconnect')
 assert.equal(end.host,hider.state.id)
 assert.equal(end.players.length,1)
 assert.ok((await sync(hunter,16000)).error)
 assert.equal((await sync(hider,16500)).state.endReason,'disconnect')
 assert.equal((await sync(hider,17000,[{type:'lobby'}])).state.endReason,'')
 await call({type:'join',code,name:'丙'},17500)
 const next=(await sync(hider,18000,[{type:'start'}])).state
 assert.equal(next.phase,'hide')
 assert.equal(next.endReason,'')
})
test('cloud: warn after five seconds without leaking tokens, and recover before timeout',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const a=await call({type:'create',name:'甲'}),{code}=a.state
 const b=await call({type:'join',code,name:'乙'})
 const sync=(player,at,commands=[])=>call({type:'sync',code,token:player.token,seq:at+1,commands},at)
 await sync(a,0,[{type:'start'}])
 assert.equal((await sync(a,4999)).state.waitingFor,undefined)
 const warning=(await sync(a,5000)).state
 assert.deepEqual(warning.waitingFor,[b.state.id])
 assert.equal(JSON.stringify(warning).includes(b.token),false)
 await sync(b,9000)
 const resumed=(await sync(a,9100)).state
 assert.equal(resumed.waitingFor,undefined)
 assert.equal(resumed.phase,'hide')
 assert.equal(resumed.players.length,2)
})
test('cloud: lobby keeps the longer invitation grace period and transfers ownership on timeout',async t=>{
 const {call,sql}=simulate()
 t.after(()=>sql.close())
 const host=await call({type:'create',name:'房主'}),{code}=host.state
 const guest=await call({type:'join',code,name:'朋友'})
 const poll=at=>call({type:'sync',code,token:guest.token,seq:at,commands:[]},at)
 assert.equal((await poll(34999)).state.host,host.state.id)
 const {state}=await poll(35001)
 assert.equal(state.host,guest.state.id)
 assert.equal(state.phase,'lobby')
 assert.equal(state.players.length,1)
 assert.equal(state.endReason,'')
})
test('cloud: checkpoints can finish out of order while clients issue simultaneous commands',async()=>{
 const {call,db,ctx}=simulate()
 const a=await call({type:'create',name:'一号'}), {code}=a.state
 const group=await Promise.all(Array.from({length:7},(_,i)=>roomRequest(db,ctx,{type:'join',name:'客人'+i,code},50)))
 const start=await call({type:'sync',code,token:a.token,seq:1,commands:[{type:'start'}]},100)
 assert.equal(start.state.players.length,8)
 const roster=start.state.players.map(p=>[p.id,p.role])
 for(const g of group){
   const fresh=await call({type:'sync',code,token:g.token,seq:1,commands:[]},132)
   assert.deepEqual(fresh.state.players.map(p=>[p.id,p.role]),roster)
 }
})
