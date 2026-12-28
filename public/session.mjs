import {maps} from './world.mjs'

// Only the three practice choices are persisted. Never store room credentials.
export function practiceSettings(saved){
  const {map,role,bots}=saved||{}
  return {
    map:Object.keys(maps).includes(map)?map:'home',
    role:['hider','hunter','random'].includes(role)?role:'hider',
    bots:Number.isInteger(bots)&&bots>=1&&bots<=7?bots:3
  }
}

export function roomCodeError(code){
  if(!code)return '请输入房间号'
  if(!/^[1-9]\d{5}$/.test(code))return '请输入有效的 6 位房间号'
  return ''
}

export function memberNotice(prev,next){
  if(!prev||prev.code!==next.code||prev.id!==next.id)return ''
  const notices=[]
  if(next.phase==='lobby'||prev.players.length!==next.players.length||prev.host!==next.host){
    const gone=prev.players.filter(p=>!p.bot&&!next.players.some(q=>p.id===q.id))
    const playing=prev.phase==='hide'||prev.phase==='hunt'
    if(gone.length){
      const who=gone.length===1?gone[0].name:gone.length+' 名玩家'
      const lost=playing&&next.endReason==='disconnect'
      notices.push(who+(lost?' 已掉线':playing?' 已离开对局':' 已离开房间'))
    }
    if(next.host&&next.host!==prev.host){
      const host=next.players.find(p=>p.id===next.host)
      if(host)notices.push((host.id===next.id?'你':host.name+' ')+'已成为新房主')
    }
  }
  if(!notices.length&&(next.phase==='hunt'||next.phase==='hide')){
    const waiting=next.waitingFor||[]
    const previous=prev.waitingFor||[]
    const lost=next.players.filter(p=>waiting.includes(p.id)&&!previous.includes(p.id))
    if(lost.length){
      const who=lost.length===1?lost[0].name:lost.length+' 名玩家'
      return who+' 连接不稳定，正在等待重连'
    }
    if(previous.length&&!waiting.length)return '其他玩家的连接已恢复'
  }
  return notices.join('，')
}

export function outcomeText({winner,endReason}){
  const losingSide=winner==='hunter'?'火柴人':'猎手'
  if(endReason==='leave')return '最后一名存活的'+losingSide+'已离开对局'
  if(endReason==='disconnect')return '最后一名存活的'+losingSide+'已掉线'
  return winner==='hunter'?'所有火柴人都被淘汰了':'还有火柴人藏得好好的'
}
