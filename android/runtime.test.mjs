import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

test('Android Back closes chat before leaving the results screen', () => {
  const window = {}
  let chatting = true, exits = 0, escapes = 0
  const dialog = {
    hidden:false,
    querySelector(selector) {
      if (selector === '.outcome') return {}
      if (selector === '[data-action="leave"]') return {click(){ exits++ }}
    }
  }
  const home = {hidden:true}
  const document = {
    getElementById(id){ return {dialog,home}[id] },
    querySelector(selector){ return selector === '#chatPanel:not([hidden])' && chatting },
    dispatchEvent(event){
      assert.equal(event.code,'Escape')
      chatting = false
      escapes++
    }
  }
  class KeyboardEvent {
    constructor(type,init){ Object.assign(this,{type},init) }
  }
  runInNewContext(readFileSync(new URL('./runtime.mjs',import.meta.url),'utf8'),{window,document,KeyboardEvent})
  assert.equal(window.duoBack(),true)
  assert.equal(escapes,1)
  assert.equal(exits,0)
  assert.equal(window.duoBack(),true)
  assert.equal(exits,1)
  dialog.hidden = true
  assert.equal(window.duoBack(),true)
  assert.equal(escapes,2)
  home.hidden = false
  assert.equal(window.duoBack(),false)
})
