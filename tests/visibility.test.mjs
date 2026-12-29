import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {roomRequest} from '../cloud/rooms.mjs'
import {Game,packGame,unpackGame,visibility,withEventSeed} from '../public/engine.mjs'
import {world,maps} from '../public/world.mjs'
import {encodeStroke,validPaint} from '../public/paint.mjs'

const sofa='#176b77',timber='#f9cd95',white='#ffffff',dark='#111931'
const touch=hex=>({x0:-1,x1:1,y0:-1,y1:0,z0:-1,z1:1,rgb:parseInt(hex.slice(1),16)})
const pose={x:0,y:0,z:0,shape:0,role:'hider'}

function coat(color,parts=13) {
  const path=[]
  for(let part=0;part<parts;part++)
    for(let v=0;v<=128;v+=16)
      for(const u of [0,42,84,127])path.push({part,u,v:Math.min(v,127)})
  const data=encodeStroke(color,3,path)
  assert.ok(validPaint(data))
  return data
}

test('a hand-painted camouflage matches a solid coat and can also spoil a matching base',()=>{
  const score=(color,paint)=>visibility({colors:[touch(sofa)]},{...pose,color,paint})
  assert.equal(score(white),1)
  assert.equal(score(sofa),.35)
  assert.equal(score(white,coat(sofa)),score(sofa))
  assert.equal(score(sofa,coat('#ff5261')),1)
  const head=coat(sofa,1),partial=score(white,head)
  assert.ok(partial>.35&&partial<1)
  assert.ok(score(white,coat(sofa,5))<partial)
  assert.equal(score(white,head+'.'+head),partial)
  assert.equal(score(white,head+'.'+coat(white,1)),1)
})

test('each visible colour can match a different surface, with proximity and no RGB averaging',()=>{
  const painted={...pose,color:'#ff0000',paint:coat('#00ffff',5)}
  const both=[touch('#ff0000'),touch('#00ffff')]
  assert.ok(Math.abs(visibility({colors:both},painted)-.35)<1e-10)
  assert.equal(visibility({colors:[touch('#808080')]},painted),1)
  const halfWay=both.map(b=>({...b,y1:-.4}))
  assert.ok(Math.abs(visibility({colors:halfWay},painted)-.675)<1e-10)
  assert.equal(visibility({colors:both},{...painted,y:1}),1)
  assert.equal(visibility({colors:[]},painted),1)
})

function practice(color,paint,map='home') {
  const g=new Game()
  g.join('h','H')
  const send=msg=>assert.equal(g.command('h',msg,0),'')
  send({type:'setup',role:'hider',bots:1,map})
  withEventSeed(4,()=>send({type:'start'}))
  send({type:'skin',shape:0,color,paint})
  send({type:'skip'})
  return g
}

test('a picked plank matches in the actual room, for both practice and restored server scans',()=>{
  // The visible finish under the spawn is lighter than the structural floor.
  const check=(color,paint,expected,target)=>{
    const g=practice(color,paint)
    const checkpoint=JSON.parse(JSON.stringify(packGame(g)))
    assert.ok(!('colors' in checkpoint))
    for(const room of [g,unpackGame(checkpoint)]){
      assert.equal(visibility(room,room.players.get('h')),expected)
      // A fixed first draw falls between the matched and unmatched chances.
      withEventSeed(2080,()=>room.tick(1))
      assert.equal(room.players.get('bot0').brain.target,target)
    }
  }
  check(white,'',1,'h')
  check(timber,'',.35,null)
  check(white,coat(timber),.35,null)
  check(timber,coat(dark),1,'h')
})

test('applying, changing the base and clearing a design update visibility immediately',()=>{
  const g=practice(white,'')
  const score=()=>visibility(g,g.players.get('h'))
  const send=fields=>assert.equal(g.command('h',{type:'skin',...fields},0),'')
  send({paint:coat(timber,1)})
  assert.ok(score()<1&&score()>.35)
  send({color:timber})
  assert.equal(score(),.35)
  send({color:dark,paint:''})
  assert.equal(score(),1)
})

test('the scan palette includes the drawn colours of all four rooms, including non-solid details',()=>{
  for(const map of Object.keys(maps)){
    const g=practice(white,'',map)
    const colors=new Set(g.colors.map(b=>b.rgb))
    for(const o of world(map).objects){
      const color=o.color||o.bg
      if(!color||color==='transparent')continue
      assert.ok(colors.has(parseInt(color.replace(/^!?#/,''),16)),map+' '+color)
    }
  }
})

test('cloud events replay the saved drawing before a bot scan and keep the result after compaction',async t=>{
  const sql=new DatabaseSync(':memory:')
  t.after(()=>sql.close())
  sql.exec(readFileSync(new URL('../drizzle/0000_rooms.sql',import.meta.url),'utf8'))
  const db={prepare:q=>({bind:(...args)=>({
    first:async()=>sql.prepare(q).get(...args),run:async()=>sql.prepare(q).run(...args)
  })})}
  const pending=[],ctx={waitUntil:p=>pending.push(p)}
  const token='a'.repeat(32)
  for(const [code,base,ink,target] of [['101010',white,timber,null],['202020',timber,dark,'h']]){
    const game=packGame(practice(base,''))
    game.code=code
    const snapshot=JSON.stringify({game,at:0,members:{[token]:{id:'h',seen:0,seq:0}}})
    sql.prepare('INSERT INTO rooms(code,revision,touched,snapshot) VALUES(?,?,?,?)').run(code,'first',0,snapshot)
    const packet={type:'sync',code,token,seq:1,commands:[{type:'skin',paint:coat(ink)}]}
    const painted=await roomRequest(db,ctx,packet,0)
    assert.equal(painted.state.players.find(p=>p.id==='h').paint,coat(ink))
    // Seed only this simulated scan. The following normal sync writes out
    // its authoritative result without waiting for the next scan at 311 ms.
    const scan={...packet,seq:2,commands:[],at:1,seed:2080}
    sql.prepare('UPDATE rooms SET inbox=? WHERE code=?').run(JSON.stringify(scan)+'\n',code)
    const reply=await roomRequest(db,ctx,{...packet,seq:3,commands:[]},151)
    assert.equal(reply.state.phase,'hunt')
    await Promise.all(pending)
    const saved=sql.prepare('SELECT snapshot,inbox FROM rooms WHERE code=?').get(code)
    assert.equal(saved.inbox,'')
    const bot=JSON.parse(saved.snapshot).game.players.find(p=>p.id==='bot0')
    assert.equal(bot.brain.target,target)
  }
})
