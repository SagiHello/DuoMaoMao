import test from 'node:test'
import assert from 'node:assert/strict'
import {CHAT_VERSION} from '../public/engine.mjs'

test('a departure on the results screen keeps chat open, including when the host leaves',async t=>{
  // Drive the real message handler and chat controller without a browser or socket.
  const nodes=new Map(),events={}
  function get(id){
    if(!nodes.has(id))nodes.set(id,{
      id,hidden:true,dataset:{},firstElementChild:{style:{}},lastElementChild:{},
      classList:{remove(){}},addEventListener(){},setAttribute(){},replaceChildren(){},
      remove(){this.isConnected=false},prepend(child){child.isConnected=true},
      focus(){document.activeElement=this},closest:()=>get('dialog'),
      querySelector:get,querySelectorAll:()=>[],
      insertAdjacentHTML(_,html){this.added=html}
    })
    return nodes.get(id)
  }
  let socket
  const stubs={
    document:{getElementById:get,querySelector:get,querySelectorAll:()=>[],addEventListener(k,fn){events[k]=fn}},
    window:{addEventListener(){}},location:new URL('http://localhost/'),
    WebSocket:class{constructor(){socket=this}},requestAnimationFrame(){}
  }
  for(const [key,value] of Object.entries(stubs)){
    const old=globalThis[key]
    globalThis[key]=value
    t.after(()=>{if(old===undefined)delete globalThis[key];else globalThis[key]=old})
  }
  await import('../public/main.mjs')
  t.mock.timers.enable({apis:['setTimeout']})
  events.click({target:{closest:()=>({dataset:{action:'create'}})}})
  const sync=(...names)=>socket.onmessage({data:JSON.stringify({
    phase:'end',id:'我',host:names[0],winner:'hider',round:1,chatVersion:CHAT_VERSION,
    players:names.map(name=>({name,id:name,role:'hider',hp:2}))
  })})
  sync('房主','我','队友')
  const input=get('chatInput'),dialog=get('dialog')
  get('chatButton').onclick()
  input.value='消息还没写完'
  input.oncompositionstart()
  for(const members of [['房主','我'],['我']]){
    sync(...members)
    assert.equal(get('chatPanel').hidden,false)
    assert.equal(dialog.inert,true)
    assert.ok(document.activeElement===input)
    assert.equal(input.value,'消息还没写完')
    assert.doesNotMatch(get('.roster').innerHTML,/队友/)
    assert.match(get('.roster').innerHTML,/我/)
  }
  assert.match(get('.waiting, [data-action="start"]').outerHTML,/再来一局/)
  assert.match(get('.ruleActions').added,/返回房间/)
  get('chatClose').onclick()
  assert.equal(dialog.inert,false)
  assert.ok(document.activeElement===get('chatButton'))
})
