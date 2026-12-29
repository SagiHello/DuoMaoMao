import {CHAT_COOLDOWN, CHAT_HISTORY, CHAT_LIMIT, cleanChat} from './engine.mjs'

const $=id=>document.getElementById(id)
const inPlay=phase=>phase==='hide'||phase==='hunt'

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
    this.latest=0
    this.input.value=''
    this.log.replaceChildren()
    $('chatEmpty').hidden=false
    this.button.hidden=true
    this.button.remove()
    this.markRead()
  }

  markRead(){
    this.unread=0
    this.badge.hidden=true
    this.button.setAttribute('aria-label','房间聊天')
    clearTimeout(this.previewTimer)
    this.preview.hidden=true
    this.preview.textContent=''
  }

  receive(room){
    // Older servers do not understand chat commands. Only enable the UI
    // when the server advertises support with the first chat array.
    if(!this.id&&!Array.isArray(room.chat))return
    this.id=room.id
    const moved=this.phase!==room.phase
    this.phase=room.phase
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
      const mine=m.from===this.id
      const row=document.createElement('div')
      const author=document.createElement('bdi')
      const body=document.createElement('span')
      row.className=mine?'chatLine self':'chatLine'
      author.textContent=mine?'我':m.name
      body.textContent=m.text
      body.dir='auto'
      row.append(author,body)
      log.append(row)
      $('chatEmpty').hidden=true
      if(log.childElementCount>CHAT_HISTORY)log.firstElementChild.remove()
      if(mine)follow=true
      if(!this.panel.hidden)continue
      if(!mine){
        this.unread++
        this.badge.hidden=false
        this.badge.textContent=this.unread>99?'99+':this.unread
        this.button.setAttribute('aria-label','房间聊天，'+this.unread+' 条未读')
      }
      if(inPlay(room.phase)){
        clearTimeout(this.previewTimer)
        this.preview.textContent=author.textContent+'　'+m.text
        this.preview.hidden=false
        this.previewTimer=setTimeout(()=>{this.preview.hidden=true},4200)
      }
    }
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
    this.send({type:'chat',text})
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
