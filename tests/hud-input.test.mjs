import test from 'node:test'
import assert from 'node:assert/strict'

test('HUD pointer focus and placement layout',async t=>{
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id))nodes.set(id,Object.assign(new EventTarget(),{
      tagName:id==='world'?'CANVAS':'DIV',firstElementChild:{style:{}},
      style:{setProperty(k,v){this[k]=v}},
      classList:{toggle(){}},focus(){document.activeElement=this}
    }))
    return nodes.get(id)
  }
  globalThis.document=Object.assign(new EventTarget(),{getElementById})
  globalThis.window=new EventTarget()
  t.after(()=>{delete globalThis.document;delete globalThis.window})
  const {Match}=await import('../public/match.mjs')
  const timer=getElementById('time').parentElement={}
  const match=new Match(()=>{},()=>{},()=>{})
  await t.test('placement hints and notices follow the bottom of a resizing timer',t=>{
    t.after(()=>{delete globalThis.innerWidth})
    const notice=getElementById('notice').style,hint=getElementById('placeHint').style
    getElementById('skip').getBoundingClientRect=()=>({width:0,left:0})
    for(const [width,bottom] of [[649,76.55],[844,55],[375,66.3]]){
      globalThis.innerWidth=width
      timer.getBoundingClientRect=()=>({bottom})
      window.dispatchEvent(new Event('resize'))
      assert.equal(hint['--hud-bottom'],Math.ceil(bottom)+'px')
      assert.equal(hint['--hud-bottom'],notice['--hud-bottom'])
      assert.equal(notice['--hud-space'],width+'px')
    }
  })
  await t.test('pointer buttons preserve Space for jumping or lifting, Tab and inputs stay native',()=>{
    Object.assign(match,{active:true,me:{role:'hider',hp:2},state:{phase:'hide'},view:{draw(){}}})
    const hud=getElementById('hud'),world=getElementById('world')
    const click=el=>{
      // Simulate the browser's default focus action on primary pointer press.
      hud.closest=selector=>el.tagName==='BUTTON'&&selector==='button'?el:null
      const e=Object.assign(new Event('pointerdown',{cancelable:true}),{button:0})
      if(hud.dispatchEvent(e))document.activeElement=el
    }
    const space=type=>{
      const e=Object.assign(new Event(type,{cancelable:true}),{code:'Space'})
      Object.defineProperty(e,'target',{value:document.activeElement})
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    const button={tagName:'BUTTON'}
    document.activeElement=button
    assert.equal(space('keydown'),false,'Tab-focused buttons keep native Space activation')
    click(button)
    assert.equal(document.activeElement,world)
    assert.ok(space('keydown'))
    assert.equal(match.jump,true)
    space('keyup')
    match.resetInput()
    let lift=0
    match.flight={move(x,z,y){lift=y},pitch:0,yaw:0}
    click(button)
    assert.ok(space('keydown'))
    match.frame(10)
    assert.equal(lift,1)
    assert.equal(match.jump,false)
    space('keyup')
    match.frame(20)
    assert.equal(lift,0)
    const input={tagName:'INPUT'}
    click(input)
    assert.equal(document.activeElement,input)
    assert.equal(space('keydown'),false)
  })
})
