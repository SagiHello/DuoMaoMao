import {CHAT_COOLDOWN, CHAT_HISTORY, CHAT_LIMIT, CHAT_VERSION, cleanChat} from './engine.mjs'

const $=id=>document.getElementById(id)
const inPlay=phase=>phase==='hide'||phase==='hunt'
const channelNames={all:'全体',team:'同阵营',dead:'淘汰'}
const channelState=()=>({messages:[],draft:'',unread:0})
const badgeText=n=>n>99?'99+':String(n)

// The server returns only new messages. Keep the log in memory for this
// membership, including across rematches, never in a shared browser profile.
export class RoomChat {
  constructor(send,menu){
    this.send=send
    this.menu=menu
    this.panel=$('chatPanel')
    this.button=$('chatButton')
    this.badge=this.button.querySelector('b')
    this.input=$('chatInput')
    this.log=$('chatLog')
    this.preview=$('chatPreview')
    this.tabs=[...$('chatTabs').querySelectorAll('button')]
    for(const tab of this.tabs)tab.onclick=()=>this.select(tab.dataset.channel)
    this.button.onclick=()=>this.open()
    $('chatClose').onclick=()=>this.close()
    this.panel.onclick=e=>{if(e.target===this.panel)this.close()}
    this.input.oninput=()=>this.count()
    this.input.oncompositionstart=()=>{this.composing=true}
    this.input.oncompositionend=()=>{this.composing=false;this.count()}
    $('chatForm').onsubmit=e=>{e.preventDefault();this.submit()}
    const resize=()=>{
      // On mobile browsers the keyboard can shrink only the visual viewport.
      const viewport=window.visualViewport
      if(this.panel.hidden||!viewport)return
      this.panel.style.height=viewport.height+'px'
      this.panel.style.top=viewport.offsetTop+'px'
      this.panel.classList.toggle('compact',viewport.height<270)
      this.bottom()
    }
    window.visualViewport?.addEventListener('resize',resize)
    window.visualViewport?.addEventListener('scroll',resize)
    this.resize=resize
    this.reset()
  }

  reset(){
    this.close()
    clearTimeout(this.cooldown)
    this.cooldown=null
    this.id=null
    this.phase=null
    this.round=null
    this.channel='all'
    this.channels={all:channelState()}
    this.latest=0
    this.input.value=''
    this.log.replaceChildren()
    $('chatEmpty').hidden=false
    this.button.hidden=true
    this.button.remove()
    this.markRead()
  }

  updateBadges(){
    let total=0
    for(const state of Object.values(this.channels))total+=state.unread
    this.badge.hidden=!total
    this.badge.textContent=badgeText(total)
    this.button.setAttribute('aria-label',(this.channel==='dead'?'淘汰频道':'房间聊天')+(total?'，'+total+' 条未读':''))
    for(const tab of this.tabs){
      const key=tab.dataset.channel
      const unread=this.channels[key]?.unread||0
      const badge=tab.querySelector('b')
      badge.hidden=!unread
      badge.textContent=badgeText(unread)
      tab.setAttribute('aria-label',channelNames[key]+(unread?'，'+unread+' 条未读':''))
    }
  }

  markRead(){
    this.channels[this.channel].unread=0
    this.updateBadges()
    clearTimeout(this.previewTimer)
    this.preview.hidden=true
    this.preview.textContent=''
  }

  select(key,focus=true){
    const next=this.channels[key]
    if(!next)return
    if(this.channels[this.channel])this.channels[this.channel].draft=this.input.value
    this.channel=key
    this.panel.dataset.channel=key
    const dead=key==='dead'
    const lobby=this.phase==='lobby'
    $('chatTitle').querySelector('span').textContent=dead?'淘汰频道':'房间聊天'
    $('chatScope').textContent=dead?'仅淘汰玩家可见':lobby?'全房间可见':key==='team'?'仅存活队友可见':'全体存活玩家可见'
    $('chatTabs').hidden=!this.channels.team
    for(const tab of this.tabs)tab.setAttribute('aria-pressed',String(tab.dataset.channel===key))
    this.log.setAttribute('aria-label',channelNames[key]+'聊天记录')
    this.log.replaceChildren()
    $('chatEmpty').querySelector('span').textContent=dead?'和已淘汰的伙伴聊聊吧':key==='team'?'和队友商量一下战术吧':'和房间里的伙伴打个招呼吧'
    $('chatEmpty').hidden=!!next.messages.length
    for(const m of next.messages)this.append(m)
    this.input.placeholder='发送至'+channelNames[key]+(dead?'频道':'')+'…'
    this.input.value=next.draft
    if(!this.panel.hidden)this.markRead()
    else this.updateBadges()
    this.count()
    if(focus)this.input.focus({preventScroll:true})
    this.bottom()
  }

  append(m){
    const row=document.createElement('div')
    const author=document.createElement('bdi')
    const body=document.createElement('span')
    row.className=m.from===this.id?'chatLine self':'chatLine'
    author.textContent=m.from===this.id?'我':m.name
    body.textContent=m.text
    body.dir='auto'
    row.append(author,body)
    this.log.append(row)
    if(this.log.childElementCount>CHAT_HISTORY)this.log.firstElementChild.remove()
    $('chatEmpty').hidden=true
  }

  receive(room){
    // Never send private messages to a legacy server that would broadcast them.
    if(room.chatVersion!==CHAT_VERSION){
      if(this.id)this.reset()
      return
    }
    this.id=room.id
    const moved=this.phase!==room.phase
    const dead=room.players.find(p=>p.id===room.id)?.hp===0
    const team=!dead&&room.phase!=='lobby'
    this.phase=room.phase
    if(this.round!==room.round||!!this.channels.dead!==dead||!!this.channels.team!==team){
      // Dying mid-composition, a rematch or returning to the lobby invalidates
      // private previews, drafts, unread counts and the old log immediately.
      this.close()
      this.round=room.round
      this.input.value=''
      clearTimeout(this.previewTimer)
      this.preview.hidden=true
      this.preview.textContent=''
      this.channels=dead?{dead:channelState()}:{all:this.channels.all??channelState()}
      if(!dead)this.channels.all.draft=''
      if(team)this.channels.team=channelState()
      this.select(dead?'dead':'all',false)
    }
    if(moved||!this.button.isConnected){
      this.preview.hidden=true
      if(room.phase==='lobby')document.querySelector('.room .head').lastElementChild.before(this.button)
      else if(room.phase==='end')document.querySelector('.outcome').prepend(this.button)
      else $('hud').append(this.button)
      this.button.hidden=false
    }
    if(!room.chat?.length)return
    const log=this.log
    let follow=log.scrollHeight-log.clientHeight-log.scrollTop<28
    for(const m of room.chat){
      if(m.id<=this.latest)continue
      this.latest=m.id
      const state=this.channels[m.channel]
      if(!state)continue
      state.messages.push(m)
      if(state.messages.length>CHAT_HISTORY)state.messages.shift()
      const mine=m.from===this.id
      if(m.channel===this.channel){
        this.append(m)
        if(mine)follow=true
        if(!this.panel.hidden)continue
      }
      if(!mine)state.unread++
      if(this.panel.hidden&&inPlay(room.phase)){
        clearTimeout(this.previewTimer)
        this.preview.textContent='['+channelNames[m.channel]+'] '+(mine?'我':m.name)+'　'+m.text
        this.preview.hidden=false
        this.previewTimer=setTimeout(()=>{this.preview.hidden=true},4200)
      }
    }
    this.updateBadges()
    if(follow)this.bottom()
  }

  bottom(){this.log.scrollTop=this.log.scrollHeight}

  open(){
    if(!this.id||!this.panel.hidden)return
    this.host=this.button.closest('main, #dialog')
    this.menu(true)
    this.markRead()
    this.panel.hidden=false
    this.host.inert=true
    this.count()
    this.resize()
    this.input.focus({preventScroll:true})
    this.bottom()
  }

  close(){
    if(this.panel.hidden)return
    this.panel.hidden=true
    this.composing=false
    this.host.inert=false
    this.menu(false)
    const target=inPlay(this.phase)?$('world'):this.button
    target.focus({preventScroll:true})
  }

  count(){
    const text=cleanChat(this.input.value)
    const length=[...text].length
    const over=length>CHAT_LIMIT
    $('chatCount').textContent=length+'/'+CHAT_LIMIT
    this.input.setAttribute('aria-invalid',String(over))
    $('chatSend').disabled=over||!length||!!this.cooldown
    return text
  }

  submit(){
    const text=this.count()
    if(this.composing||this.panel.hidden||$('chatSend').disabled)return
    this.send({type:'chat',text,channel:this.channel,round:this.round})
    this.channels[this.channel].draft=''
    this.input.value=''
    this.cooldown=setTimeout(()=>{this.cooldown=null;this.count()},CHAT_COOLDOWN)
    this.count()
    if(inPlay(this.phase))this.close()
    else this.input.focus({preventScroll:true})
  }

  keydown(e){
    if(!this.id||e.altKey||e.metaKey||e.ctrlKey||e.defaultPrevented)return
    if(this.panel.hidden){
      if(e.repeat||e.isComposing||e.target.tagName==='INPUT')return
      if(e.code!=='KeyT'&&!(e.key==='Enter'&&e.target.tagName!=='BUTTON'))return
      e.preventDefault()
      this.open()
      return
    }
    if(e.isComposing||this.composing||e.keyCode===229)return
    if(e.key==='Escape'||e.code==='Escape'){
      e.preventDefault()
      if(!e.repeat)this.close()
    }else if(e.key==='Tab'){
      const first=$('chatClose'), last=$('chatSend').disabled?this.input:$('chatSend')
      if(document.activeElement===(e.shiftKey?first:last)||!this.panel.contains(document.activeElement)){
        e.preventDefault()
        const target=e.shiftKey?last:first
        target.focus()
      }
    }
  }
}
