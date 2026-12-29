import {aim} from './aim.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {Game,HIDE_MS,SHOT_MS} from '../public/engine.mjs'

// Drive the real HUD state transitions without creating a WebGL context.
test('spectator label, switch control and camera follow live teammates only',async t=>{
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id))nodes.set(id,{
      firstElementChild:{style:{}},lastElementChild:{},style:{setProperty(){}},
      classList:{toggle(){},remove(){}},addEventListener(){},animate(){},focus(){}
    })
    return nodes.get(id)
  }
  globalThis.document={getElementById,addEventListener(){},querySelectorAll:()=>[]}
  const events={}
  globalThis.window={DUO_PUBLIC:true,addEventListener(type,fn){events[type]=fn}}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  const {Match}=await import('../public/match.mjs')
  const notices=[],commands=[],camera=[]
  const match=new Match(msg=>commands.push(msg),()=>{},message=>notices.push(message))
  match.view={setup(){},clear(){},draw(_,id,yaw,pitch){camera.push({id,yaw,pitch})}}
  const press=(code,extra={})=>events.keydown({code,target:{tagName:'CANVAS'},preventDefault(){},...extra})
  const alive=name=>({id:name,role:'hider',name,hp:2,color:'#abcdef',shape:0,yaw:1,pitch:-.45})
  const room=(hp,teammates=[],phase='hunt')=>({
    id:'me',phase,map:'home',remaining:10000,shots:[],
    players:[{...alive('me'),hp},{...alive('猎手'),role:'hunter'},...teammates.map(alive)]
  })
  const bar=getElementById('spectate')
  function check(name=null,switchable=false){
    assert.equal(match.spectator,name)
    assert.equal(bar.hidden,!name)
    assert.equal(bar.firstElementChild.textContent,name?'观战中 · '+name:'')
    assert.equal(bar.lastElementChild.hidden,!switchable)
  }
  match.start(room(2))
  check()
  match.receive(room(2,['薄荷','橘子']))
  const eliminated=room(0,['薄荷','橘子'])
  Object.assign(eliminated.players.at(-1),{yaw:-2,pitch:.25})
  match.receive(eliminated)
  check('薄荷',true)
  assert.equal(getElementById('spectateCount').textContent,'1/2')
  match.frame(100)
  assert.deepEqual(camera.at(-1),{id:'薄荷',yaw:1,pitch:-.45})
  match.action('next')
  check('橘子',true) // no new snapshot yet
  match.frame(150)
  assert.deepEqual(camera.at(-1),{id:'橘子',yaw:-2,pitch:.25})
  assert.equal(getElementById('spectateCount').textContent,'2/2')
  match.receive(room(0,['薄荷','橘子']))
  check('橘子',true)
  match.frame(200)
  assert.ok(camera.at(-1).yaw>-2&&camera.at(-1).pitch<.25,'follow movement of the selected teammate')
  match.rotate(10,-10,true)
  const yaw=match.yaw
  match.frame(match.freeLookUntil-1)
  assert.equal(camera.at(-1).yaw,yaw,'temporary free look')
  match.frame(match.freeLookUntil+100)
  assert.ok(camera.at(-1).yaw>yaw,'resume following automatically')
  match.action('prev')
  check('薄荷',true)
  assert.deepEqual(commands,[],'watching never sends player input')
  match.menu(true)
  press('KeyE')
  match.action('next')
  match.menu(false)
  press('KeyQ',{target:{tagName:'INPUT'}})
  press('KeyQ',{target:{tagName:'TEXTAREA'}})
  press('KeyE',{isComposing:true})
  press('KeyE',{repeat:true})
  check('薄荷',true)
  match.receive(room(0,['薄荷','橘子','可乐']))
  press('KeyQ')
  check('可乐',true)
  press('KeyE')
  check('薄荷',true)
  const lost=room(0,['薄荷','橘子'])
  lost.players[2].hp=0
  match.receive(lost)
  check('橘子')
  press('KeyE')
  check('橘子')
  match.receive(room(0,['薄荷']))
  check('薄荷')
  match.receive(room(0))
  check()
  const draws=camera.length
  match.frame(2000)
  assert.equal(camera.length,draws,'never fall back to the hunter when the last teammate leaves')
  const otherTeam=room(0,['薄荷','橘子'])
  otherTeam.players[0].role='hunter'
  match.receive(otherTeam)
  check('猎手')
  match.receive(room(0,['橘子']))
  match.finish(room(0,['橘子'],'end'))
  check()
  match.action('next')
  check()

  match.start(room(2))
  match.receive(room(2))
  notices.length=0
  match.finish(room(0,[],'end'))
  check()
  assert.deepEqual(notices,[],'no misleading spectator message on final elimination')
  match.start(room(2))
  match.receive(room(0,['薄荷']))
  match.stop()
  check()

  // Feed the same camera the authoritative states of a four-human room.
  // The player in front of the hunter gets hit twice; the two other
  // teammates must remain selectable, including after a chat exchange.
  const game=new Game('425781')
  for(const id of ['a','b','c','d'])game.join(id,id)
  game.command('a',{type:'start'},0)
  const hunter=game.humans.find(p=>p.role==='hunter')
  const victim=game.humans.find(p=>p.role==='hider'&&p.x===0)
  const peers=game.humans.filter(p=>p!==victim&&p!==hunter)
  const state=t=>game.snapshot(victim.id,t)
  match.start(state(0))
  match.receive(state(0))
  const fire=at=>game.command(hunter.id,aim(hunter,victim),at)
  fire(HIDE_MS)
  match.receive(state(HIDE_MS))
  assert.equal(victim.hp,1)
  check()
  const at=HIDE_MS+SHOT_MS+5
  fire(at)
  match.receive(state(at))
  assert.equal(victim.hp,0)
  check(peers[0].id,true)
  press('KeyE')
  check(peers[1].id,true)
  assert.equal(game.command(victim.id,{type:'chat',channel:'dead',round:game.round,text:'加油'},at+1),'')
  match.receive(state(at+1))
  check(peers[1].id,true)
  game.leave(peers[1].id)
  match.receive(state(at+2))
  check(peers[0].id)
  game.leave(peers[0].id)
  assert.equal(game.phase,'end')
  match.finish(state(at+3))
  check()
})
