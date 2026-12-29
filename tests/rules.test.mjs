import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {icon} from '../public/icons.mjs'
import {rulesContent} from '../public/rules.mjs'

test('rules keep the hider, paint and hunter badges with their topics independent of row order',()=>{
  const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8')
  const html=rulesContent()
  const badges=[
    ['hider','Box','火柴人','#028a84'],
    ['paint','Palette','给自己画伪装','#7042b1'],
    ['hunter','Crosshair','猎手','#cf3c32']
  ]
  for(const [topic,name,title,color] of badges){
    const line=html.split('data-rule="'+topic+'"')[1]?.split('data-rule=')[0]
    assert.ok(line?.includes(icon(name))&&line.includes('<h3>'+title),topic)
    const style=css.split('[data-rule="'+topic+'"] .badge')[1]?.split('}')[0]
    assert.ok(style?.includes('color:'+color),topic)
  }
  assert.doesNotMatch(css,/\.line:nth-child\([^)]+\)\s+\.badge/)
})
