import test from 'node:test'
import assert from 'node:assert/strict'
import { Lobby } from '../public/lobby.mjs'
import { CloudRoom } from '../public/cloud.mjs'
import { Game } from '../public/engine.mjs'

// Track replacement of the panel separately from updates to its fields.
function panel(){
  const fields=new Map()
  const maps=['home','garage','gallery','studio'].map(value=>({
    dataset:{action:'map',value}, classList:{toggle(){}},
    setAttribute(name,val){this[name]=val}
  }))
  return {
    maps,
    mounts:0,
    set innerHTML(html){this.mounts++;fields.clear();this.html=html},
    querySelector(key){
      if(!fields.has(key))fields.set(key,{})
      return fields.get(key)
    },
    querySelectorAll(selector){return selector.startsWith('.map')?maps:[]},
    replaceChildren(){fields.clear()}
  }
}

test('cloud edits stay responsive across an earlier in-flight reply and a burst larger than the queue limit',()=>{
  const game=new Game('123456')
  game.join('host','房主')
  const root=panel()
  const cloud={state:game.snapshot('host'),commands:[],schedule(){},notify:assert.fail}
  const lobby=new Lobby(root,msg=>CloudRoom.prototype.send.call(cloud,msg))
  const render=()=>lobby.render(game.snapshot('host'),{online:true,queued:cloud.commands})
  render()
  lobby.adjust(1)
  const first=cloud.commands.shift()
  for(let i=0;i<8;i++)lobby.adjust(1)
  assert.equal(root.querySelector('.memberCount').textContent,'8 / 8')
  assert.equal(root.querySelector('[data-action="more"]').disabled,true)
  for(let i=0;i<30;i++){
    lobby.adjust(-1)
    lobby.adjust(1)
  }
  assert.deepEqual(cloud.commands,[{type:'setup',bots:7}])
  game.command('host',first)
  render()
  assert.equal(root.querySelector('.stepper output').textContent,'7')
  lobby.adjust(-1)
  assert.equal(game.command('host',cloud.commands.shift()),'')
  render()
  assert.equal(game.bots,6)
  assert.equal(root.querySelector('.memberCount').textContent,'7 / 8')
  for(let i=0;i<8;i++)lobby.adjust(-1)
  assert.deepEqual(cloud.commands,[{type:'setup',bots:0}])
  assert.equal(root.mounts,1)
})

test('new arrivals keep their seat when previously queued cloud edits fill the room',()=>{
  const game=new Game('123456')
  game.join('host','房主')
  const root=panel()
  const queued=[{type:'setup',map:'gallery'},{type:'setup',bots:7}]
  const lobby=new Lobby(root,assert.fail)
  lobby.render(game.snapshot('host'),{online:true,queued:[]})
  game.join('guest','访客')
  lobby.render(game.snapshot('host'),{online:true,queued})
  assert.equal(root.querySelector('.memberCount').textContent,'8 / 8')
  for(const msg of queued)assert.equal(game.command('host',msg),'')
  assert.equal(game.map,'gallery')
  assert.equal(game.bots,6)
  assert.equal(game.humans.length,2)
})

test('LAN clicks accumulate and reconcile in order even when a human takes the last slot',()=>{
  const game=new Game('123456')
  game.join('host','房主')
  const queue=[]
  const root=panel()
  const lobby=new Lobby(root,msg=>queue.push(msg))
  const render=()=>lobby.render(game.snapshot('host'))
  render()
  for(let i=0;i<8;i++)lobby.adjust(1)
  assert.deepEqual(queue.map(m=>m.bots),[1,2,3,4,5,6,7])
  game.join('guest','访客')
  render()
  for(const msg of queue){
    if(!game.command('host',msg))render()
    assert.equal(root.querySelector('.stepper output').textContent,'6')
  }
  assert.equal(game.bots,6)
  assert.equal(root.mounts,1)
  game.leave('guest')
  render()
  lobby.adjust(1)
  assert.equal(queue.length,8)
  assert.equal(queue.at(-1).bots,7)
})

test('guest controls become editable on host transfer and practice enforces its own lower bound',()=>{
  const game=new Game('123456')
  game.join('host','房主')
  game.join('guest','访客')
  const root=panel()
  const sent=[]
  const lobby=new Lobby(root,msg=>sent.push(msg))
  lobby.render(game.snapshot('guest'))
  lobby.adjust(1)
  assert.equal(sent.length,0)
  assert.equal(root.querySelector('.ownerHint').hidden,false)
  assert.equal(root.querySelector('[data-action="more"]').disabled,true)
  assert.ok(root.maps.every(button=>button.disabled))
  game.leave('host')
  game.command('guest',{type:'setup',map:'studio'})
  lobby.render(game.snapshot('guest'))
  assert.equal(root.querySelector('.ownerHint').hidden,true)
  assert.equal(root.querySelector('[data-action="more"]').disabled,false)
  assert.ok(root.maps.every(button=>!button.disabled))
  assert.deepEqual(root.maps.map(button=>button['aria-pressed']),['false','false','false','true'])
  assert.equal(root.mounts,1)
  lobby.adjust(1)
  assert.deepEqual(sent,[{type:'setup',bots:1}])
  lobby.reset()
  game.setBots(3)
  lobby.render(game.snapshot('guest'),{solo:true})
  for(let i=0;i<4;i++)lobby.adjust(-1)
  assert.deepEqual(sent.map(m=>m.bots),[1,2,1])
  assert.match(root.html,/title="返回主菜单"/)
})
