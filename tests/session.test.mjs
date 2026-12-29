import test from 'node:test'
import assert from 'node:assert/strict'
import {practiceSettings,roomCodeError,memberNotice,outcomeText} from '../public/session.mjs'

test('practice settings preserve only valid map, role and computer count',()=>{
  const expected={map:'studio',role:'hunter',bots:1}
  assert.deepEqual(practiceSettings({...expected,code:'123456',id:'user'}),expected)
  assert.deepEqual(practiceSettings({map:'constructor',role:'invalid',bots:8}),practiceSettings())
  assert.deepEqual(practiceSettings(null),{map:'home',role:'hider',bots:3})
  assert.equal(practiceSettings({bots:7}).bots,7)
})

test('room number validation matches the six-digit public server format',()=>{
  assert.equal(roomCodeError(''),'请输入房间号')
  for(const code of ['000000','012345','099999','234','1234567','1a3456'])assert.match(roomCodeError(code),/6 位/)
  for(const code of ['100000','999999'])assert.equal(roomCodeError(code),'')
})

test('room notices exclude bots and show departures and new host together',()=>{
  const me={id:'a',name:'小明'},host={id:'b',name:'小美'}
  const prev={code:'123456',host:'b',id:'a',phase:'lobby',players:[me,host]}
  const next={...prev,players:[me],host:'a'}
  assert.equal(memberNotice(null,next),'')
  assert.equal(memberNotice(prev,next),'小美 已离开房间，你已成为新房主')
  assert.equal(memberNotice({...prev,players:[me,host,{id:'c',bot:true}]},prev),'')
  assert.match(memberNotice({...prev,phase:'hunt'},{...next,phase:'end',endReason:'disconnect'}),/小美 已掉线/)
  assert.match(outcomeText({winner:'hider',endReason:'disconnect'}),/猎手已掉线/)
  assert.match(outcomeText({winner:'hunter',endReason:'leave'}),/火柴人已离开对局/)
  assert.match(outcomeText({winner:'hunter'}),/淘汰/)
})

test('connection warning appears only once per interruption and clears on recovery',()=>{
  const ok={phase:'hide',players:[{id:'b',name:'小美'}]}
  const slow={...ok,waitingFor:['b']}
  assert.match(memberNotice(ok,slow),/小美 连接不稳定/)
  assert.equal(memberNotice(slow,slow),'')
  assert.match(memberNotice(slow,ok),/已恢复/)
  assert.equal(memberNotice(slow,{...ok,phase:'end'}),'')
})
