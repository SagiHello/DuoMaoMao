import {icon as I} from './icons.mjs'
import {Flight} from './flight.mjs'
import {View} from './render.mjs'
import {shapes} from './world.mjs'
import {SHOT_MS,predictPlayer} from './engine.mjs'

const $=id=>document.getElementById(id)
const canvas=$('world'),keys=new Set()
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
const two=i=>String(i).padStart(2,'0')
const livingHider=p=>p.role==='hider'&&p.hp>0
// A profile or front view of each folded pose. Slot 0 is the standing figure.
const formPaths=[
 [12,4,'M12 8v6m-6-2 6-4 6 4M8 21l4-7 4 7'],
 [14,5,'M15 9l3 9H12l-4-7-4 8M15 10l-4 3-5 1'],
 [12,5,'M12 9v8M4 13l5-4h6l5 4M12 17l-6-2-2 3 5 2h6l5-2-2-3-6 2'],
 [11,4,'M12 8l2 7v5h7M14 15l-8-1-2 6M12 8l-3 3H5m7-3 4 1 2 4'],
 [5,11,'M9 13l6 1 6-1M10 13l-3 4H2M15 14l3 3h4'],
 [5,14,'M9 15l7 3-2-7-8-4M16 18l4-8-8-3M9 15l-1-5'],
 [5,13,'M9 10l6-2 4 5 2 5M9 10l1 5-3 4M15 8l-1 6 3 4'],
 [12,5,'M12 9v9H2m10 0h10M4 7l8 4 8-4'],
 [12,18,'M5 21v-5l7-3 7 3v5M12 13V9L6 3m6 6 6-6']
]
function formIcon(i){
 const [x,y,path]=formPaths[i+1]
 return '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><circle cx="'+x+'" cy="'+y+'" r="2.9" fill="currentColor"/><path d="'+path+'" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>'
}
const colors=['#edb671','#ffffff','#dbdfe4','#81929c','#364654','#181b28','#fd6651','#ffbf38','#85ce61','#31b5ac','#3b81db','#ab7fc5']
function toolBar(){
 const slots=[{name:'火柴人'},...shapes].map(({name},i)=>'<button class="slot" aria-label="'+name+' ('+i+')" title="'+name+' ('+i+')" data-action="shape" data-value="'+(i-1)+'">'+formIcon(i-1)+'<b>'+i+'</b></button>').join('')
 const palette=colors.map(c=>'<button data-action="color" data-value="'+c+'" style="background:'+c+'" title="'+c+'"></button>').join('')
 $('toolbar').innerHTML='<div class="row bar">'+slots+'<button title="选择颜色 (C)" data-action="palette" class="slot" id="colorBtn">'+I('Palette')+'<b>C</b></button></div><div id="picker" hidden><div class="row"><h3>伪装颜色</h3><button data-action="palette" title="收起">'+I('X')+'</button></div><div class="colors">'+palette+'</div><div class="row pickerTools"><label class="row"><input type="color" id="custom" aria-label="自定义颜色">自定义</label><button class="row" data-action="pipette">'+I('Pipette')+'场景取色</button></div></div>'
}

// A cloud response describes the player just as the server accepted a batch
// of input. Replay the held controls from that batch, then the newer changes.
// The predicted copy only drives rendering. Never predict beyond a short outage.
function advance(local,now){
  const end=Math.min(now,local.until)
  while(local.at<end){
    const next=Math.min(end,local.at+1000/60)
    predictPlayer(local.player,local.state.map,local.input,(next-local.at)/1000)
    local.input.jump=false
    local.at=next
  }
}
export class Match {
 constructor(send,sound,toast,pause){
   Object.assign(this,{send,sound,toast,pause})
   toolBar()
   this.resetInput()
   this.bind()
 }
 resetInput(){
   this.local=null
   this.pending=[]
   keys.clear()
   this.stick={x:0,z:0}
   this.drag=null
   this.jump=false
   this.lift=0
   this.firing=false
   this.lastInput=0
   $('pad').firstElementChild.style.transform=''
 }
 start(room){
   this.view??=new View(canvas)
   this.view.setup(room.map)
   this.active=true
   this.state=null
   this.yaw=0;this.pitch=-.365
   this.lastFire=-1000
   this.lastShot=0;this.lastSkin=''
   this.spectate()
   this.lastT=0
   this.hudKey=''
   this.resetInput()
   this.cancelTool()
   canvas.focus({preventScroll:true})
 }
 stop(){
   this.active=false
   this.state=null
   this.spectate()
   this.view?.clear()
   this.resetInput()
   this.unlock()
   this.cancelTool()
 }
 finish(state){
   this.receive(state)
   this.active=false
   this.spectate()
   this.resetInput()
   this.unlock()
   this.cancelTool()
 }
 menu(on){
   this.paused=on
   if(on){this.unlock();this.resetInput();this.cancelTool()}
 }
 unlock(){
   if(document.pointerLockElement)document.exitPointerLock()
 }
 cancelTool(){
   const was=this.picking||this.flight||this.scoped||!$('picker').hidden
   if(this.flight){
     this.flight=null
     this.view.preview()
     $('placing').hidden=true
     $('hud').classList.remove('placing')
     this.resetInput()
     this.hints()
   }
   if(this.scoped)this.scope(false)
   this.picking=false
   $('picker').hidden=true
   canvas.classList.remove('sample')
   if(was)$('notice').hidden=true
   return was
 }
 scope(on){
   this.scoped=on
   this.view.zoom(on)
   $('scope').setAttribute('aria-pressed',String(on))
 }
 get hunter(){return this.me?.role==='hunter'}
 get blind(){return this.hunter&&this.state?.phase==='hide'}
 get controls(){return this.active&&!this.paused&&!this.blind}
 get playing(){return this.controls&&this.me?.hp>0}
 get alone(){return this.state?.code==='000000'}
 get spectator(){return this.watching?.id??null}
 get teammates(){
   if(this.me?.hp!==0||this.state?.phase!=='hunt')return []
   return this.state.players.filter(p=>p.id!==this.me.id&&p.role===this.me.role&&p.hp>0)
 }
 spectate(peers=[],step=0){
   const index=peers.findIndex(p=>p.id===this.spectator)
   const position=index<0?0:(index+step+peers.length)%peers.length
   const current=peers[position]
   if(current&&current.id!==this.spectator){
     this.drag=null
     this.freeLookUntil=0
     this.yaw=current.yaw
     this.pitch=current.pitch
   }
   // Keep the newest pose, even when the selected teammate hasn't changed.
   this.watching=current
   const bar=$('spectate')
   const label=current?'观战中 · '+current.name:''
   if(bar.firstElementChild.textContent!==label)bar.firstElementChild.textContent=label
   const counter=$('spectateCount')
   const number=peers.length>1?(position+1)+'/'+peers.length:''
   if(counter.textContent!==number)counter.textContent=number
   bar.lastElementChild.hidden=peers.length<2
   bar.hidden=!current
 }
 reconcile(room,me){
   if(!this.playing||room.phase==='end'){
     this.local=null
     this.pending=[]
     return
   }
   const now=performance.now()
   const at=clamp(room.localInputAt??now,now-650,now)
   const player={...me}
   const state={...room,players:room.players.map(p=>p.id===me.id?player:p)}
   const local=this.local={player,state,at,until:now+650,input:{...room.localInput}}
   this.pending=this.pending.filter(change=>change.at>at)
   for(const change of this.pending){
     advance(local,change.at)
     local.input={...change.input}
   }
   advance(local,now)
 }
 receive(room){
   if(!this.active)return
   const old=this.me,prior=this.state?.phase
   this.state=room
   this.me=room.players.find(p=>p.id===room.id)
   const me=this.me
   if(this.flight&&room.phase!=='hide')this.cancelTool()
   const alive=room.players.filter(livingHider)
   if(!me.hp||this.spectator)this.spectate(this.teammates)
   if(window.DUO_PUBLIC&&!this.alone)this.reconcile(room,me)
   this.deadline=performance.now()+room.remaining
   if(prior!==room.phase&&room.phase!=='end'){
     this.sound('start')
     if(this.hunter)this.pitch=-.065
     if(!this.blind)this.toast(room.phase==='hide'?'点「摆放」选择藏身处，或直接移动':this.hunter?'搜寻开始，找到所有火柴人！':'猎手出动了，小心！',2600)
   }
   if(old&&prior&&old.hp>me.hp){
     this.sound('damage')
     $('beHit').animate([{opacity:1},{opacity:0}],620)
     if(!me.hp){this.resetInput();this.unlock();this.cancelTool()}
     if(room.phase!=='end'&&(me.hp||this.spectator))this.toast(me.hp?'被击中！还剩 1 点生命':'你被淘汰了，正在观战')
   }
   for(const s of room.shots){
     if(s.seq<=this.lastShot)continue
     this.lastShot=s.seq
     if(s.id!==me.id)this.sound('shoot')
     else if(s.hit){
       this.sound('hit')
       const alive=room.players.find(p=>p.id===s.hit)?.hp
       $('hit').textContent=alive?'命中 1 枪':'已淘汰'
       $('hit').animate([{opacity:1,transform:'translate(-50%,0)'},{opacity:0,transform:'translate(-50%,-20px)'}],690)
       $('cross').animate([{color:'#ff3333',scale:1.6},{color:'#fff',scale:1}],300)
     }
   }
   const key=[room.phase,me.hp,alive.length,this.alone,this.hunter,room.players.length].join('-')
   if(this.hudKey!==key){
     this.hudKey=key
     $('roleName').innerHTML=this.hunter?I('Crosshair')+' 猎手':I('Box')+' 火柴人'
     $('roleName').className=this.hunter?'red':'green'
     $('hearts').hidden=this.hunter
     $('hearts').innerHTML=[0,1].map(i=>I('Heart',i<me.hp?'life':'lost')).join('')
     $('phaseName').textContent=room.phase==='hide'?'躲藏阶段':'搜寻阶段'
     $('phaseName').className=room.phase==='hide'?'green':'gold'
     $('alive').innerHTML=I('Users')+'存活 '+alive.length+'/'+room.players.filter(p=>p.role==='hider').length
     $('blind').hidden=!this.blind
     if(this.blind)$('blind').innerHTML='<div class="waitCard">'+I('Crosshair')+'<h2>你是猎手</h2><p>火柴人正在躲藏，倒计时结束后出发</p><span class="row">'+I('Target')+'同一目标命中两枪即可淘汰</span></div>'
     $('toolbar').hidden=this.hunter||!me.hp
     $('place').hidden=this.hunter||!me.hp||room.phase!=='hide'
     $('scope').hidden=!this.hunter||!me.hp||room.phase!=='hunt'
     $('cross').hidden=!this.hunter||this.blind
     $('skip').hidden=!(this.alone&&room.phase==='hide')
     $('hud').classList.toggle('inactive',!me.hp||this.blind)
     $('hud').classList.toggle('hunter',this.hunter)
     this.hints()
   }
   if(this.lastSkin!==me.shape+me.color){
     if(this.lastSkin&&!this.hunter)this.sound('change')
     this.lastSkin=me.shape+me.color
     document.querySelectorAll('[data-action="shape"]').forEach(b=>{
       const selected=+b.dataset.value===me.shape
       b.classList.toggle('selected',selected)
       b.setAttribute('aria-pressed',String(selected))
     })
     $('colorBtn').style.setProperty('--chosen',me.color)
     if(document.activeElement!==$('custom'))$('custom').value=me.color
   }
 }
 hints(){
   if(!this.state)return
   const locked=!!document.pointerLockElement
   $('hints').innerHTML=!this.me.hp||this.blind?'':(this.flight?[
     ['WASD','移动镜头'],['空格 / Shift','升降'],['点击','选点'],['Esc','取消']
   ]:[
     ['WASD','移动'],['空格','跳跃'],[locked?'Esc':'拖动',locked?'释放鼠标':'转向'],
     ...(locked?[]:[['点击','锁定视角']]),
     ...(this.hunter?[['左键 / F','射击']]:[['1–8','姿势'],['0','站立'],['C','取色']])
   ]).map(([key,action])=>'<span><kbd>'+key+'</kbd>'+action+'</span>').join('')
 }
 action(name,v){
   if(name==='prev'||name==='next'){
     if(this.controls&&this.spectator)this.spectate(this.teammates,name==='prev'?-1:1)
     return
   }
   if(!this.playing)return
   if(this.flight){
     if(name==='confirmPlace'&&this.flight.ray){
       const ray=this.flight.ray
       const {facing,tilt}=this.flight
       this.cancelTool()
       this.yaw=facing
       this.pitch=tilt
       this.send({type:'place',...ray})
     }else if(name==='cancelPlace'||name==='place')this.cancelTool()
     return
   }
   switch(name){
     case 'scope':
       if(this.hunter)this.scope(!this.scoped)
       break
     case 'place':
       if(this.hunter||this.state.phase!=='hide')return
       this.unlock()
       this.cancelTool()
       this.resetInput()
       this.send({type:'input',forward:0,right:0,yaw:this.yaw,pitch:this.pitch})
       this.flight=new Flight(this.view,this.state,this.me,this.yaw)
       $('notice').hidden=true
       $('hud').classList.add('placing')
       $('placing').hidden=false
       canvas.focus({preventScroll:true})
       this.hints()
       break
     case 'shape': this.cancelTool();this.send({type:'skin',shape:+v});break
     case 'palette':
       this.unlock()
       $('notice').hidden=true
       this.picking=false;canvas.classList.remove('sample')
       $('picker').hidden=!$('picker').hidden
       $('custom').value=this.me.color
       break
     case 'color':
       this.send({type:'skin',color:v})
       this.cancelTool()
       break
     case 'pipette':
       $('picker').hidden=true;this.picking=true
       canvas.classList.add('sample')
       this.toast('点选场景里的颜色，Esc 取消',8000)
       break
     case 'jump':this.jump=true;break
     case 'fire':this.shoot();break
   }
 }
 shoot(){
   const now=performance.now()
   if(!this.hunter||!this.playing||now-this.lastFire<SHOT_MS)return
   this.sound('shoot');this.lastFire=now
   this.send({type:'shoot',yaw:this.yaw,pitch:this.pitch})
 }
 rotate(dx,dy,isTouch=false){
   if(this.spectator&&(dx||dy))this.freeLookUntil=performance.now()+1200
   const k=(isTouch?.0056:.0032)/(this.scoped?3:1)
   if(this.flight){
     this.flight.yaw-=dx*k
     this.flight.pitch=clamp(this.flight.pitch-dy*k,-1.565,1.565)
     return
   }
   this.yaw-=dx*k
   this.pitch=clamp(this.pitch-dy*k,this.hunter?-1.565:-1.4,this.hunter?1.565:1.4)
 }
 bind(){
   // Keep keyboard navigation native, but a pointer-operated button must
   // not capture the next Space intended for a jump or camera lift.
   $('hud').addEventListener('pointerdown',e=>{
     if(!this.active||this.paused||e.button!==0||!e.target.closest('button'))return
     e.preventDefault()
     canvas.focus({preventScroll:true})
   })
   $('spectate').innerHTML='<span aria-live="polite"></span><div class="spectateControls">'+
     '<button data-action="prev" class="row" aria-label="上一位队友" aria-keyshortcuts="Q" title="上一位队友 (Q)">'+I('ChevronLeft')+'<kbd>Q</kbd></button>'+
     '<b id="spectateCount"></b>'+
     '<button data-action="next" class="row" aria-label="下一位队友" aria-keyshortcuts="E" title="下一位队友 (E)"><kbd>E</kbd>'+I('ChevronRight')+'</button></div>'
   // The timer switches between one and two rows and changes size with the viewport.
   const timer=$('time').parentElement
   const noticeLayout=()=>{
     const {bottom}=timer.getBoundingClientRect()
     if(!bottom)return
     const skip=$('skip').getBoundingClientRect()
     const reserve=skip.width?innerWidth-skip.left+8:0
     for(const el of [$('notice'),$('placeHint')])el.style.setProperty('--hud-bottom',Math.ceil(bottom)+'px')
     $('notice').style.setProperty('--hud-space',Math.floor(innerWidth-2*reserve)+'px')
   }
   if(window.ResizeObserver){
     const observer=new ResizeObserver(noticeLayout)
     for(const el of [timer,$('hud'),$('skip')])observer.observe(el)
   }
   $('custom').addEventListener('change',e=>this.action('color',e.target.value))
   document.addEventListener('pointerlockchange',()=>{this.hints();this.firing=false})
   window.addEventListener('resize',()=>{this.view?.resize();noticeLayout()})
   window.addEventListener('blur',()=>this.resetInput())
   document.addEventListener('visibilitychange',()=>{if(document.hidden)this.resetInput()})
   window.addEventListener('keyup',e=>keys.delete(e.code))
   window.addEventListener('keydown',e=>{
     if(!this.controls||e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return
     if(e.target.isContentEditable||['INPUT','TEXTAREA'].includes(e.target.tagName)||(e.code==='Space'&&e.target.tagName==='BUTTON'))return
     if(this.spectator&&(e.code==='KeyQ'||e.code==='KeyE')){
       e.preventDefault()
       if(!e.repeat)this.action(e.code==='KeyQ'?'prev':'next')
       return
     }
     keys.add(e.code)
     if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault()
     if(e.repeat||!this.playing)return
     if(e.code==='KeyR'){this.action('place');return}
     if(this.flight)return
     if(e.code==='KeyZ')this.action('scope')
     if(e.code==='Space')this.jump=true
     if(e.code==='KeyF')this.shoot()
     if(!this.hunter){
       if(e.code==='KeyC')this.action('palette')
       if(/^Digit[0-8]$/.test(e.code))this.action('shape',Number(e.code[5])-1)
     }
   })
   canvas.addEventListener('contextmenu',e=>e.preventDefault())
   canvas.addEventListener('pointerdown',e=>{
     if(!this.controls)return
     if(this.picking){
       const c=this.view.sample(e.clientX/innerWidth,e.clientY/innerHeight)
       if(c)this.action('color',c)
       else this.toast('请点选墙面、地板或家具')
       return
     }
     if(!this.flight&&!this.scoped&&this.cancelTool())return
     if(document.pointerLockElement){
       if(e.button===0){this.firing=true;this.shoot()}
       return
     }
     canvas.setPointerCapture(e.pointerId)
     this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,d:0}
   })
   canvas.addEventListener('pointermove',e=>{
     if(!this.controls||document.pointerLockElement)return
     const d=this.drag
     if(!d||d.id!==e.pointerId)return
     const x=e.clientX-d.x,y=e.clientY-d.y
     this.rotate(x,y,e.pointerType!=='mouse')
     d.x=e.clientX;d.y=e.clientY;d.d+=Math.abs(x)+Math.abs(y)
   })
   document.addEventListener('mousemove',e=>{
     if(document.pointerLockElement&&this.controls)this.rotate(e.movementX,e.movementY)
   })
   canvas.addEventListener('pointerup',e=>{
     if(!this.drag||this.drag.id!==e.pointerId)return
     if(this.flight&&this.drag.d<6&&e.button===0){
       this.flight.choose(this.view.selectRay(e.clientX/innerWidth,e.clientY/innerHeight),this.me)
     }else if(!this.flight&&this.drag.d<6&&e.button===0&&this.playing&&e.pointerType==='mouse'){
       this.shoot()
       try{canvas.requestPointerLock?.()?.catch(()=>{})}catch{}
     }
     this.drag=null
   })
   for(const evt of ['pointerup','pointercancel'])window.addEventListener(evt,e=>{
     if(this.drag?.id===e.pointerId)this.drag=null
     this.firing=false
   })
   for(const [id,sign] of [['rise',1],['descend',-1]]){
     const btn=$(id)
     btn.onpointerdown=e=>{btn.setPointerCapture(e.pointerId);this.lift=sign}
     btn.onlostpointercapture=()=>{if(this.lift===sign)this.lift=0}
   }
   const pad=$('pad')
   function steer(e){
     const b=pad.getBoundingClientRect()
     const dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2
     const rim=.34*b.width, f=Math.max(rim,Math.hypot(dx,dy))
     this.stick={x:dx/f,z:-dy/f}
     pad.firstElementChild.style.transform='translate('+dx*rim/f+'px,'+dy*rim/f+'px)'
   }
   pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);steer.call(this,e)}
   pad.onpointermove=e=>{if(pad.hasPointerCapture(e.pointerId))steer.call(this,e)}
   pad.onlostpointercapture=()=>{this.stick={x:0,z:0};pad.firstElementChild.style.transform=''}
   $('fire').onpointerdown=e=>{e.preventDefault();this.firing=true;this.shoot()}
 }
 frame(t){
   if(!this.active||!this.state)return
   const dt=this.lastT?Math.min(.09,(t-this.lastT)/1000):.02
   this.lastT=t
   if(this.local)advance(this.local,performance.now())
   const seconds=Math.max(0,Math.ceil((this.deadline-performance.now())/1000))
   const timer=two(Math.floor(seconds/60))+':'+two(seconds%60)
   if($('time').textContent!==timer){
     $('time').textContent=timer
     $('time').classList.toggle('urgent',seconds<11)
   }
   if(this.controls){
     const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
     this.rotate(axis('ArrowRight','ArrowLeft')*670*dt,axis('ArrowDown','ArrowUp')*480*dt)
     if(this.flight){
       this.flight.move(axis('KeyD','KeyA')+this.stick.x,axis('KeyW','KeyS')+this.stick.z,
         axis('Space','ShiftLeft')-Number(keys.has('ShiftRight'))+this.lift,dt)
       this.view.draw(this.state,this.me.id,this.yaw,this.pitch,dt,t/1000,this.flight)
       return
     }
     if(this.firing||keys.has('KeyF'))this.shoot()
     if(this.playing&&(t-this.lastInput>32||this.jump)){
       this.lastInput=t
       const msg={type:'input',yaw:this.yaw,pitch:this.pitch,jump:this.jump,
         forward:axis('KeyW','KeyS')+this.stick.z,right:axis('KeyD','KeyA')+this.stick.x}
       if(this.jump&&(this.local?.player??this.me).onGround)this.sound('jump')
       if(this.local&&this.local.at<this.local.until){
         this.pending.push({at:this.local.at,input:msg})
         this.local.input={...msg}
       }
       this.jump=false
       this.send(msg)
     }
   }
   // Follow the team's view between network updates. Dragging or using the
   // arrow keys briefly overrides it. Take the short path across ±π.
   if(this.watching&&!this.drag&&t>=this.freeLookUntil){
     const turn=this.watching.yaw-this.yaw
     const blend=1-Math.exp(-dt*18)
     this.yaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*blend
     this.pitch+=(this.watching.pitch-this.pitch)*blend
   }
   const focusId=this.me.hp?this.me.id:this.spectator
   if(!this.blind&&focusId)this.view.draw(this.local?.state??this.state,focusId,this.yaw,this.pitch,dt,t/1000)
 }
}
