import test from 'node:test'
import assert from 'node:assert/strict'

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
  globalThis.window={addEventListener(){}}
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  const {Match}=await import('../public/match.mjs')
  const notices=[]
  const match=new Match(()=>{},()=>{},message=>notices.push(message))
  match.view={setup(){},clear(){}}
  const alive=name=>({id:name,role:'hider',name,hp:2,color:'#abcdef',shape:0})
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
  match.receive(room(0,['薄荷','橘子']))
  check('薄荷',true)
  match.action('next')
  check('橘子',true) // no new snapshot yet
  match.receive(room(0,['薄荷','橘子']))
  check('橘子',true)
  match.receive(room(0,['薄荷']))
  check('薄荷')
  match.receive(room(0))
  check()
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
})
