import {CHAT_VERSION} from './engine.mjs'

// The session token lives only in this instance. Only a room number goes in links.
// Pages serves the browser build from a project subdirectory. Keep invitations
// on that project, but use the same room service as the original public site.
export const pagesRoot=typeof location!=='undefined'
  && location.origin==='https://sagihello.github.io'
  && /^\/DuoMaoMao\/(?:public\/)?(?:index\.html)?$/.test(location.pathname)
  ? location.origin+'/DuoMaoMao/' : ''
const endpoint=pagesRoot?'https://duomaomao-3d.rosyflour256.chatgpt.site/api/room':'/api/room'
const options=payload=>({
  // A closing tab may disappear before a CORS preflight can complete. Use a
  // simple POST for this message only, with the token still in the body.
  method:'POST', headers:{'Content-Type':pagesRoot&&payload.type==='leave'?'text/plain;charset=UTF-8':'application/json'},
  ...(pagesRoot?{credentials:'omit',redirect:'error'}:{}),
  body:JSON.stringify(payload),cache:'no-store',referrerPolicy:'no-referrer'
})
const active=state=>state.phase==='hide'||state.phase==='hunt'
const transition=cmd=>cmd.type==='start'||cmd.type==='lobby'
const urgent=cmd=>cmd.type==='chat'||cmd.type==='place'
// Placement clears the server's held controls. A previously sent packet
// (including a retry from an older client) can have input before placement.
function heldInput(commands=[]){
  for(let i=commands.length-1;i>=0;i--){
    const cmd=commands[i]
    if(cmd.type==='place')return null
    if(cmd.type==='input')return cmd
  }
}
const encoder=new TextEncoder()
const bytes=value=>encoder.encode(JSON.stringify(value)).byteLength
function wireCommand(cmd){
  // A legacy public-only server ignores the channel. Give it no plain
  // text to broadcast if a request reaches it during a rollout.
  if(cmd.type!=='chat'||!cmd.channel||cmd.channel==='all')return cmd
  const {text,...metadata}=cmd
  return {...metadata,channelText:text}
}
const cadence=state=>{
  if(!active(state)||document.hidden)return 1500
  if(state.phase==='hide'&&state.players.find(p=>p.id===state.id)?.role==='hunter'){
    return state.remaining>1200?1000:120
  }
  return 110
}

export class CloudRoom {
  constructor(receive,notify,failed){
    Object.assign(this,{receive,notify,failed})
    this.seq=0
    this.placeSerial=0
    this.placeIds=new WeakMap()
    this.chatAfter=0
    this.commands=[]
    this.visibility=()=>{
      if(document.hidden)this.input=null
      this.schedule(0)
    }
    document.addEventListener('visibilitychange',this.visibility)
  }

  open(entry){
    this.exchange(entry)
  }

  send(msg){
    if(this.closed||!this.state)return
    if(msg.type==='input'){
      // Replace stale axes and angles, but do not lose a quick jump between polls.
      this.input={...msg,jump:!!(msg.jump||this.input?.jump)}
      this.inputAt=performance.now()
    }else{
      // Start, rematch and return are mutually exclusive. Hold the first
      // choice through queueing, the request and any retries of that packet.
      if(transition(msg)&&(this.transitionPending||active(this.state)||
         (msg.type==='lobby'&&this.state.phase!=='end')))return
      // Only the latest unsent bot count matters. Keep map changes and
      // commands already in flight separate so they retain their ordering.
      const last=this.commands[this.commands.length-1]
      if(msg.type==='setup'&&last?.type==='setup'&&msg.bots!==undefined&&last.bots!==undefined&&
         msg.map===undefined&&last.map===undefined){
        this.commands[this.commands.length-1]=msg
        return
      }
      if(this.commands.length>=20)return this.notify('网络较慢，请稍后再试')
      if(transition(msg))this.transitionPending=true
      // A jump pressed before the drop must never get merged into a new
      // movement sample from after the drop.
      if(msg.type==='place'){
        this.input=null
        // Local-only receipt. Keep it on the queued object (even for a
        // retried packet), never on the wire or in another player's view.
        msg={...msg}
        this.placeIds.set(msg,++this.placeSerial)
      }
      this.commands.push(msg)
      if(urgent(msg)||!active(this.state))this.schedule(0)
      if(msg.type==='place')return this.placeSerial
    }
  }

  schedule(delay){
    if(this.closed||this.busy||!this.state)return
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.sync(),delay)
  }

  sync(){
    const now=performance.now()
    let input=this.input??null
    if(input&&now-this.inputAt>250)input=null
    // Preserve normal input priority, but never overtake a queued placement.
    // If a backlog keeps the drop waiting, stop the previous walk immediately.
    let beforeInput=this.commands.reduce((n,cmd,i)=>cmd.type==='place'?i+1:n,0)
    if((!input||beforeInput)&&(this.lastInput?.forward||this.lastInput?.right)){
      this.commands.unshift({...this.lastInput,jump:false,forward:0,right:0})
      beforeInput++
    }
    const paintAck={}
    for(const p of this.state.players??[])if(p.paint&&p.paintRev)paintAck[p.id]=p.paintRev
    const commands=[]
    const packet={type:'sync',...this.session,seq:++this.seq,chatAfter:this.chatAfter,chatVersion:CHAT_VERSION,paintAck,commands}
    if(this.commands.some(c=>c.type==='place'||(c.type==='skin'&&c.paint!==undefined)))packet.round=this.state.round
    // Measure the actual UTF-8 payload, including private chat field names,
    // commas and the session envelope. Leave the unsent suffix in order.
    let budget=4096-bytes(packet)
    while((input||this.commands.length)&&commands.length<10){
      const takeInput=input&&beforeInput===0
      const cmd=wireCommand(takeInput?input:this.commands[0])
      const cost=bytes(cmd)+(commands.length?1:0)
      if(cost>budget){
        if(commands.some(c=>c.type!=='input'))break
        // Every legal action fits alongside movement. Never let a malformed
        // oversized action stall all later packets or cause a fatal HTTP 413.
        if(transition(cmd))this.transitionPending=false
        this.notify('操作数据过长，请重新尝试')
      }else{
        commands.push(cmd)
        budget-=cost
      }
      if(takeInput)input=null
      else{
        this.commands.shift()
        if(beforeInput)beforeInput--
      }
    }
    // A full packet may end just before or just after the placement. Retain
    // its following input so the next frame can still update axes and angles.
    this.input=input
    this.lastInput=heldInput(commands)??null
    this.exchange(packet,now)
  }

  async exchange(packet,sentAt=performance.now(),attempt=0){
    if(this.closed)return
    this.busy=true
    const sync=packet.type==='sync'
    const started=performance.now()
    const request=this.request=new AbortController()
    const timeout=setTimeout(()=>request.abort(),sync?3800:11000)
    let data
    try{
      const response=await fetch(endpoint,{...options(packet),signal:request.signal})
      if(response.status>=500||response.status===429||response.status===408)throw Error()
      data=await response.json()
      if(!data.error&&(!data.state||(!sync&&!data.token)))throw Error()
    }catch{
      if(this.closed)return
      // Never retry a join/create that might already have made a player.
      // A sync retry uses exactly the same sequence number and command batch.
      if(sync&&attempt<3){
        if(attempt===1)this.notify('网络不稳定，正在重新连接…')
        this.timer=setTimeout(()=>this.exchange(packet,sentAt,attempt+1),300*2**attempt)
        return
      }
      return this.failed(sync?'连接中断，请重新加入房间':'连不上游戏服务器，请检查网络后重试')
    }finally{
      clearTimeout(timeout)
    }
    if(this.closed)return
    if(data.error)return this.failed(data.error)
    this.busy=false
    // A rejected action also gets an acknowledgement. Allow a corrected
    // attempt, but don't release the guard for an unrelated poll.
    if(packet.commands?.some(transition))this.transitionPending=false
    const next=data.state
    if(!sync)this.session={code:next.code,token:data.token}
    // Only an explicit, matching revision means unchanged. A missing
    // revision is a clear, a hidden player or an older worker's full state.
    const prev=this.state
    if(sync&&prev&&prev.code===next.code&&prev.id===next.id&&prev.round===next.round){
      for(const p of next.players??[]){
        if(!p.paintRev||p.paint!==undefined||packet.paintAck?.[p.id]!==p.paintRev)continue
        const cached=prev.players?.find(q=>q.id===p.id&&q.paintRev===p.paintRev)
        if(cached?.paint)p.paint=cached.paint
      }
    }
    // RoomChat clears the log on an incompatible server. Never acknowledge
    // messages that it cannot display. Refill from our join floor on return.
    if(next.chatVersion!==CHAT_VERSION)this.chatAfter=0
    else if(next.chat?.length)this.chatAfter=next.chat.at(-1).id
    const input=heldInput(packet.commands)
    // A reply to an older poll is not a verdict on the latest drop.
    // Rejected drops must also release the matching local prediction.
    for(const cmd of packet.commands??[]){
      if(this.placeIds.has(cmd))next.localPlaceId=this.placeIds.get(cmd)
    }
    // A reconnect can skip the result screen entirely. Discard the previous
    // round's pending movement and actions even if the rematch is active.
    if(prev&&active(prev)&&(!active(next)||prev.round!==next.round)){
      this.lastInput=this.input=null
      this.commands=this.commands.filter(cmd=>cmd.type==='chat')
    }else if(input!==undefined){
      // A retry can return a newer snapshot of an already executed batch.
      // Never simulate the retry delay again, or jump a second time after
      // landing. A still-attached player has yet to take the release step.
      next.localInputAt=attempt?started:sentAt
      if(input){
        const mayHaveJumped=attempt&&input.jump&&!next.players?.some(p=>p.id===next.id&&p.pin)
        next.localInput=mayHaveJumped?{...input,jump:false}:input
      }
    }
    this.state=next
    this.receive(next)
    if(data.warning)this.notify(data.warning)
    else if(attempt>=2)this.notify('连接已恢复')
    const flush=this.commands.length&&(!active(next)||this.commands.some(urgent))
    const delay=flush?0:cadence(next)
    this.schedule(Math.max(0,delay-(performance.now()-started)))
  }

  close(unloading=false){
    if(this.closed)return
    this.closed=true
    clearTimeout(this.timer)
    this.request?.abort()
    document.removeEventListener('visibilitychange',this.visibility)
    if(!this.session)return
    const request=options({type:'leave',...this.session})
    this.session=null
    // Queue the leave before the browser tears down the tab. A string body
    // is text/plain. Use the usual keepalive path if the queue is full.
    if(unloading&&pagesRoot){
      try{if(navigator.sendBeacon?.(endpoint,request.body))return}catch{}
    }
    fetch(endpoint,{...request,keepalive:true}).catch(()=>{})
  }
}
