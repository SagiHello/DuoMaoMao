import {icon as I} from './icons.mjs'
import {Studio} from './studio.mjs'
import {readPaint} from './paint.mjs'
import {Flight} from './flight.mjs'
import {View} from './render.mjs'
import {shapes} from './world.mjs'
import {SHOT_MS,predictPlayer} from './engine.mjs'

const $=id=>document.getElementById(id)
const canvas=$('world'),keys=new Set()
const movementKeys=new Set(['KeyW','KeyA','KeyS','KeyD'])
const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
const predictionMs=650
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
const torsos=['M12 9v4','M15 10l2 6','M12 10v5','M12 9l2 5','M10 13l5 1','M10 15l5 2','M10 10l5-2','M12 10v6','M12 13V9']
function formIcon(i){
 const [x,y,path]=formPaths[i+1]
 return '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><circle cx="'+x+'" cy="'+y+'" r="3.1" fill="currentColor"/><path d="'+torsos[i+1]+'" fill="none" stroke="currentColor" stroke-width="5.7" stroke-linecap="round"/><path d="'+path+'" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>'
}

function toolBar(){
 const slots=[{name:'火柴人'},...shapes].map(({name},i)=>'<button class="slot" aria-label="'+name+' ('+i+')" title="'+name+' ('+i+')" data-action="shape" data-value="'+(i-1)+'">'+formIcon(i-1)+'<b>'+i+'</b></button>').join('')
 $('toolbar').innerHTML='<div class="row bar">'+slots+'<button title="伪装画室 · 取色和绘画 (C)" aria-label="伪装画室 (C)" aria-haspopup="dialog" data-action="palette" class="slot" id="colorBtn">'+I('Palette')+'<b>C</b></button></div>'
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
function predictedRoom(room,player){
  return {...room,players:room.players.map(p=>p.id===player.id?player:p)}
}
export class Match {
 constructor(send,sound,toast,pause){
   Object.assign(this,{send,sound,toast,pause})
   toolBar()
   this.resetInput()
   this.bind()
 }
 resetInput(keepMovement=false){
   this.slide=null
   const meter=$('slideMeter')
   if(meter)meter.hidden=true
   // Changing tools must not require lifting and pressing a movement key or
   // the joystick again. Flight lift and other one-shot actions never carry over.
   if(keepMovement){
     for(const key of keys)if(!movementKeys.has(key))keys.delete(key)
   }else{
     this.local=null
     this.pending=[]
     this.placedAt=null
     keys.clear()
     this.clearStick()
   }
   this.drag=null
   this.jump=false
   this.lift=0
   this.firing=false
   this.lastInput=keepMovement?-Infinity:0
 }
 clearStick(){
   const pad=$('pad')
   if(this.stickPointer){
     const {id}=this.stickPointer
     this.stickPointer=null
     this.lastInput=-Infinity
     pad.classList.remove('steering')
     pad.style.setProperty('--pad-top','')
     if(pad.hasPointerCapture?.(id))pad.releasePointerCapture?.(id)
   }
   this.stick={x:0,z:0}
   pad.firstElementChild.style.transform=''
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
 cancelTool(resume=false){
   const was=this.studio?.active||this.picking||this.flight||this.scoped||this.drag?.place
   if(this.studio?.active)this.studio.close()
   if(this.drag?.place)this.drag=null
   if(this.flight){
     this.flight=null
     this.view.preview()
     $('placing').hidden=true
     $('hud').classList.remove('placing','direct')
     canvas.classList.remove('dropping','blocked')
     this.resetInput(resume)
     if(resume)canvas.focus({preventScroll:true})
     this.hints()
   }
   if(this.scoped)this.scope(false)
   this.picking=false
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
 get controls(){return this.active&&!this.paused&&!this.blind&&!this.studio?.active}
 get playing(){return this.controls&&this.me?.hp>0}
 get placementAvailable(){
   const phase=this.state?.phase
   // A late hunt snapshot must not break a drag at the end of the hiding timer.
   return (phase==='hide'||(phase==='hunt'&&performance.now()<this.deadline))&&livingHider(this.me)
 }
 get canPlace(){return this.controls&&this.placementAvailable}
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
   if(!this.playing||!['hide','hunt'].includes(room.phase)){
     this.local=null
     this.pending=[]
     return
   }
   const now=performance.now()
   // A request sent before the drop can still return afterwards. Refresh
   // damage, peers and the match clock without replaying pre-drop movement.
   if(this.placedAt?.ticket&&this.local&&now<this.local.until&&this.placementAvailable&&
      (room.localPlaceId??0)<this.placedAt.ticket){
     this.local.player.hp=me.hp
     this.local.state=predictedRoom(room,this.local.player)
     advance(this.local,now)
     return
   }
   const at=clamp(room.localInputAt??now,now-predictionMs,now)
   const player={...me}
   const state=predictedRoom(room,player)
   const local=this.local={player,state,at,until:now+predictionMs,input:{...room.localInput}}
   this.pending=this.pending.filter(change=>change.at>at)
   for(const change of this.pending){
     advance(local,change.at)
     local.input={...change.input}
   }
   advance(local,now)
 }
 movement(){
   return {type:'input',yaw:this.yaw,pitch:this.pitch,jump:this.jump,
     forward:axis('KeyW','KeyS')+this.stick.z,right:axis('KeyD','KeyA')+this.stick.x}
 }
 // A fixed camera and a blank wall give almost no visual cue that a
 // stationary pose has moved. Measure the local pose, never raw input or a
 // teammate's coordinates. Start a new distance when direction changes.
 showSlide(t){
   const meter=$('slideMeter')
   if(!meter)return
   const p=this.local?.player??this.me
   if(!this.playing||this.hunter||this.flight||this.picking||!p.onGround||
      !(p.tight||(p.pin&&p.pin!=='y+'))){
     this.slide=null
     if(!meter.hidden)meter.hidden=true
     return
   }
   const {x,y,z,pin,placementId}=p
   const prev=this.slide
   if(!prev||prev.pin!==pin||prev.placementId!==placementId){
     meter.hidden=true
     this.slide={x,y,z,pin,placementId,at:t,distance:0}
     return
   }
   const {forward,right}=this.movement()
   const dx=x-prev.x,dy=y-prev.y,dz=z-prev.z,d=Math.hypot(dx,dy,dz)
   Object.assign(prev,{x,y,z})
   if(!forward&&!right){
     prev.at=t
     prev.distance=0
     if(t>prev.until)meter.hidden=true
     return
   }
   const stopped=d<.00001
   if(stopped&&t-prev.at<300)return
   const compact=globalThis.innerWidth<=720
   let text=compact?'换个方向':'受阻 · 换个方向'
   if(!stopped){
     const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
     const up=pin&&pin[0]!=='y'?dy:-s*dx-c*dz
     const side=c*dx-s*dz
     const dir=(Math.round(Math.atan2(side,up)*4/Math.PI)+8)%8
     prev.distance=(prev.dir===dir?prev.distance:0)+d
     prev.at=t
     prev.dir=dir
     text='↑↗→↘↓↙←↖'[dir]+(compact?' ':' 移动 ')+prev.distance.toFixed(2)+' m'
   }
   prev.until=t+950
   meter.classList.toggle('stopped',stopped)
   if(meter.firstElementChild.textContent!==text)meter.firstElementChild.textContent=text
   if(meter.hidden)meter.hidden=false
 }
 sendInput(msg){
   if(this.local&&this.local.at<this.local.until){
     this.pending.push({at:this.local.at,input:msg})
     this.local.input={...msg}
   }
   this.send(msg)
 }
 receive(room){
   if(!this.active)return
   const old=this.me,prior=this.state?.phase
   const newRound=this.state&&this.state.round!==room.round
   this.state=room
   this.me=room.players.find(p=>p.id===room.id)
   const me=this.me
   this.deadline=performance.now()+room.remaining
   if((this.flight||this.drag?.place)&&(newRound||!this.canPlace))this.cancelTool()
   if(newRound)this.resetInput()
   if(this.flight?.selection&&old&&(old.shape!==me.shape||old.color!==me.color||old.paint!==me.paint)){
     if(this.drag?.place&&this.drag.moved){
       this.flight.changed=true
       this.previewDrag(this.drag)
     }else this.flight.choose(this.flight.selection,me)
   }
   const alive=room.players.filter(livingHider)
   if(!me.hp||this.spectator)this.spectate(this.teammates)
   if(window.DUO_PUBLIC&&!this.alone)this.reconcile(room,me)
   if(this.placedAt){
     const {x,y,z,pin,until,ticket}=this.placedAt
     const matched=me.pin===pin&&Math.hypot(me.x-x,me.y-y,me.z-z)<.001
     if(!this.placementAvailable||performance.now()>=until)this.placedAt=null
     else if(ticket?room.localPlaceId>=ticket:matched){
       this.placedAt=null
       if(matched&&this.playing&&!this.flight){
         const wall=pin[0]!=='y'
         const touch=window.matchMedia?.('(pointer: coarse)').matches
         const move=touch?(wall?'正对墙面推摇杆上下横移，跳跃脱离':'摇杆移动，跳跃脱离')
           :(wall?'正对墙面 W/S 上下，A/D 横移，空格脱离':'WASD 移动，空格脱离')
         this.toast('已贴合 · '+move,wall?2600:1800)
       }
     }
   }
   if(prior!==room.phase&&(room.phase==='hide'||room.phase==='hunt')){
     this.sound('start')
     if(this.hunter)this.pitch=-.065
     if(!this.blind&&!this.flight)this.toast(room.phase==='hide'?'拖动自己，松手藏好 · 点「摆放」可飞到高处':this.hunter?'霰弹枪能同时击中圈内多个目标，按住可连发':'猎手出动了，仍可拖动自己或点「摆放」换位置',2600)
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
     else if(s.hits?.length||s.hit){
       this.sound('hit')
       const hits=s.hits?.length||1
       const kills=s.kills??Number(room.players.find(p=>p.id===s.hit)?.hp===0)
       $('hit').textContent=hits===1?(kills?'已淘汰':'命中 1 枪'):
         '命中 '+hits+' 人'+(kills?' · 淘汰 '+kills+' 人':'')
       $('hit').animate([{opacity:1,transform:'translate(-50%,-100%)'},{opacity:1,offset:.58},{opacity:0,transform:'translate(-50%,-145%)'}],490)
       $('cross').animate([{color:'#ff4348'},{color:'#ffdb3b',offset:.6},{color:'#fff'}],325)
     }
   }
   const key=[room.phase,me.hp,me.pin,alive.length,this.alone,this.hunter,room.players.length].join('-')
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
     if(this.blind)$('blind').innerHTML='<div class="waitCard">'+I('Crosshair')+'<h2>你是猎手</h2><p>火柴人正在躲藏，倒计时结束后出发</p><span class="row">'+I('Target')+'霰弹枪一枪可命中多人，同一目标两枪淘汰</span></div>'
     $('toolbar').hidden=this.hunter||!me.hp
     $('place').hidden=!this.placementAvailable
     $('scope').hidden=!this.hunter||!me.hp||room.phase!=='hunt'
     $('cross').hidden=!this.hunter||this.blind
     $('skip').hidden=!(this.alone&&room.phase==='hide')
     $('hud').classList.toggle('inactive',!me.hp||this.blind)
     $('hud').classList.toggle('hunter',this.hunter)
     this.hints()
   }
   const look=me.shape+me.color+(me.paint||'')
   if(this.lastSkin!==look){
     if(this.lastSkin&&!this.hunter)this.sound('change')
     this.lastSkin=look
     document.querySelectorAll('[data-action="shape"]').forEach(b=>{
       const selected=+b.dataset.value===me.shape
       b.classList.toggle('selected',selected)
       b.setAttribute('aria-pressed',String(selected))
     })
     const hues=new Set([me.color])
     readPaint(me.paint,c=>hues.add(c))
     const stripes=[...hues].slice(0,5).map((c,i,a)=>c+' '+100*i/a.length+'% '+100*(i+1)/a.length+'%')
     $('colorBtn').style.setProperty('--chosen',hues.size>1?'linear-gradient(135deg,'+stripes.join(',')+')':me.color)
   }
 }
 hints(){
   if(!this.state)return
   const locked=!!document.pointerLockElement
   $('hints').innerHTML=!this.me.hp||this.blind?'':(this.flight?[
     ['WASD','移动镜头'],['空格 / Shift','升降'],['左键','拖放'],['右键','转向'],['Esc','取消']
   ]:[
     ['WASD','移动'],['空格',this.me.pin?'脱离':'跳跃'],[locked?'Esc':'拖动',locked?'释放鼠标':this.hunter?'转向':'360° 环视'],
     ...(locked?[]:this.placementAvailable?[['拖动自己','摆放'],['点空处','锁定视角']]:[['点击','锁定视角']]),
     ...(this.hunter?[['左键 / F','霰弹射击']]:[['1–8','姿势'],['0','站立'],['C','取色绘画']])
   ]).map(([key,action])=>'<span><kbd>'+key+'</kbd>'+action+'</span>').join('')
 }
 startPlacement(drag=null){
   if(!this.canPlace)return
   this.unlock()
   this.cancelTool()
   this.resetInput(true)
   this.drag=drag
   if(this.local)advance(this.local,performance.now())
   this.sendInput({type:'input',forward:0,right:0,yaw:this.yaw,pitch:this.pitch})
   this.flight=new Flight(this.view,this.state,this.local?.player??this.me,this.yaw,!!drag)
   $('notice').hidden=true
   $('hud').classList.add('placing')
   $('hud').classList.toggle('direct',!!drag)
   $('placing').hidden=false
   canvas.focus({preventScroll:true})
   this.hints()
 }
 action(name,v){
   if(name==='prev'||name==='next'){
     if(this.controls&&this.spectator)this.spectate(this.teammates,name==='prev'?-1:1)
     return
   }
   if(!this.playing)return
   if(this.flight){
     if(name==='confirmPlace'&&this.flight.ray&&!this.drag&&this.canPlace){
       const {ray,at,facing,tilt}=this.flight
       this.cancelTool(true)
       const cloud=window.DUO_PUBLIC&&!this.alone
       const now=performance.now()
       // A solo game may synchronously deliver its authoritative snapshot.
       if(!cloud)this.placedAt={...at,until:now+2000}
       const ticket=this.send({type:'place',...ray,round:this.state.round})
       if(cloud){
         if(!Number.isSafeInteger(ticket)||ticket<=0)return
         // The local ticket counts requests. The player counter counts
         // successful placements and tells the renderer when to snap to one.
         const placementId=(this.local?.player.placementId??this.me.placementId??0)+1
         const player={...this.me,...at,placementId,vy:0,onGround:true,moving:false}
         delete player.tight
         const until=now+predictionMs
         this.placedAt={...at,ticket,until}
         this.pending=[]
         this.local={player,state:predictedRoom(this.state,player),at:now,until,input:{}}
       }
       this.yaw=facing
       this.pitch=tilt
       // Queue a held direction before the immediate room sync fires. That
       // way the same packet can carry both the drop and the first step.
       if(cloud){
         const held=this.movement()
         if(held.forward||held.right){
           this.lastInput=now
           this.sendInput(held)
         }
       }
     }else if(name==='cancelPlace'||name==='place')this.cancelTool(true)
     return
   }
   switch(name){
     case 'scope':
       if(this.hunter)this.scope(!this.scoped)
       break
     case 'place':this.startPlacement();break
     case 'shape': this.cancelTool();this.send({type:'skin',shape:+v});break
     case 'palette':
       if(this.hunter)return
       this.unlock()
       this.cancelTool()
       this.resetInput()
       this.send({type:'input',forward:0,right:0,yaw:this.yaw,pitch:this.pitch})
       this.studio??=new Studio(this)
       this.studio.open(this.me)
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
     if(this.flight.direct)return
     const pitch=this.flight.pitch
     this.flight.yaw-=dx*k
     this.flight.pitch=clamp(this.flight.pitch-dy*k,-1.565,1.565)
     if(dx||pitch!==this.flight.pitch)this.flight.changed=true
     return
   }
   const turn=this.hunter?k:isTouch?Math.max(.0062,Math.PI/Math.max(320,globalThis.innerWidth||1000)):.004
   const limit=this.hunter?1.565:Math.PI/2
   this.yaw=(this.yaw-dx*turn)%(2*Math.PI)
   this.pitch=clamp(this.pitch-dy*turn,-limit,limit)
 }
 cancelDrag(id){
   const d=this.drag
   if(!d||(id!==undefined&&id!==d.id&&id!==d.second?.id))return
   this.drag=null
   if(this.flight?.direct)this.cancelTool()
   else if(d.place){
     if(d.moved)this.flight?.choose(null)
     canvas.classList.remove('dropping','blocked')
   }
 }
 previewDrag(d,held=true){
   if(this.flight.changed||d.x!==d.previewX||d.y!==d.previewY){
     const ray=this.view.selectRay(d.x/innerWidth,d.y/innerHeight,this.flight)
     this.flight.choose(ray,this.me,d.moved)
     d.previewX=d.x
     d.previewY=d.y
   }else if(held)return
   canvas.classList.toggle('dropping',held)
   canvas.classList.toggle('blocked',held&&!this.flight.ray)
 }
 movePointer(e){
   const d=this.drag
   if(!d)return
   const p=e.pointerId===d.id?d:e.pointerId===d.second?.id?d.second:null
   if(!p)return
   const {clientX:x,clientY:y}=e,up=e.type==='pointerup'
   if(!this.controls||document.pointerLockElement||!(x>=0&&x<innerWidth&&y>=0&&y<innerHeight)||
      (d.place&&(!this.canPlace||(up?e.button!==0:e.buttons===0)))){
     this.cancelDrag()
     return
   }
   const dx=x-p.x,dy=y-p.y
   p.x=x;p.y=y
   d.moved||=Math.hypot(d.x-d.startX,d.y-d.startY)>=(d.touch?8:5)
   if(d.place){
     if(up&&document.elementFromPoint&&document.elementFromPoint(x,y)!==canvas){this.cancelDrag();return}
     // A click on yourself is neither a placement nor a request for pointer lock.
     if(d.moved&&!this.flight)this.startPlacement(d)
     // Show the first preview immediately. Coalesce subsequent samples
     // into the next draw, always flushing the final position on release.
     if(this.flight&&(up||d.moved&&d.previewX===undefined))this.previewDrag(d,!up)
   }else{
     const gain=d.second ? .5 : 1
     this.rotate(dx*gain,dy*gain,d.touch)
   }
   if(!up)return
   if(d.second){
     if(p===d)Object.assign(d,d.second)
     d.second=null
     return
   }
   this.drag=null
   if(d.place){
     if(!this.flight)this.toast('拖动自己，松手摆放',1200)
     else if(d.moved&&this.flight.ray)this.action('confirmPlace')
     else if(this.flight.direct){
       this.cancelTool(true)
       this.toast('这里放不下，请换个位置',1400)
     }
   }else if(!this.flight&&!d.self&&!d.moved&&e.button===0&&this.playing&&e.pointerType==='mouse'){
     this.shoot()
     try{canvas.requestPointerLock?.()?.catch(()=>{})}catch{}
   }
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
   document.addEventListener('pointerlockchange',()=>{this.cancelDrag();this.hints();this.firing=false})
   const resetPointers=()=>{
     this.cancelDrag()
     this.clearStick()
     this.lift=0
   }
   window.screen?.orientation?.addEventListener?.('change',resetPointers)
   window.addEventListener('resize',()=>{
     resetPointers()
     this.view?.resize()
     noticeLayout()
   })
   const unfocus=()=>{if(this.flight)this.cancelTool();else this.resetInput()}
   window.addEventListener('blur',unfocus)
   document.addEventListener('visibilitychange',()=>{if(document.hidden)unfocus()})
   // Send starts and stops on the next frame, without increasing the
   // normal polling rate for held keys, auto-repeat or joystick movement.
   window.addEventListener('keyup',e=>{
     if(keys.delete(e.code)&&movementKeys.has(e.code))this.lastInput=-Infinity
   })
   window.addEventListener('keydown',e=>{
     if(!this.controls||e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return
     if(e.target.isContentEditable||['INPUT','TEXTAREA'].includes(e.target.tagName)||(e.code==='Space'&&e.target.tagName==='BUTTON'))return
     if(this.spectator&&(e.code==='KeyQ'||e.code==='KeyE')){
       e.preventDefault()
       if(!e.repeat)this.action(e.code==='KeyQ'?'prev':'next')
       return
     }
     if(!keys.has(e.code)&&movementKeys.has(e.code))this.lastInput=-Infinity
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
   for(const evt of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
     canvas.addEventListener(evt,e=>{if(this.picking)this.studio.sample(e)})
   }
   canvas.addEventListener('pointerdown',e=>{
     if(!this.controls)return
     const {pointerId:id,clientX:x,clientY:y}=e,touch=e.pointerType==='touch'
     if(this.drag){
       // A second finger on the scene turns the flight camera. Touches on
       // the movement pad and lift buttons never enter this handler.
       const d=this.drag
       if(touch&&d.touch&&this.flight&&!this.flight.direct&&!d.second){
         canvas.setPointerCapture(id)
         if(d.place&&d.moved)this.flight.choose(null)
         canvas.classList.remove('dropping','blocked')
         d.second={id,x,y}
         d.place=false
         d.moved=true
       }
       return
     }
     if(!this.flight&&!this.scoped&&this.cancelTool())return
     if(document.pointerLockElement){
       if(e.button===0){this.firing=true;this.shoot()}
       return
     }
     canvas.setPointerCapture(id)
     const self=e.button===0&&this.playing&&!this.hunter&&!this.flight&&this.view.grabs(this.me.id,x,y,touch)
     const place=e.button===0&&this.canPlace&&(!!this.flight||self)
     this.drag={id,x,y,startX:x,startY:y,place,self,touch,moved:false}
   })
   document.addEventListener('mousemove',e=>{
     if(document.pointerLockElement&&this.controls)this.rotate(e.movementX,e.movementY)
   })
   for(const evt of ['pointermove','pointerup'])canvas.addEventListener(evt,e=>this.movePointer(e))
   for(const evt of ['pointercancel','lostpointercapture','pointerleave'])canvas.addEventListener(evt,e=>this.cancelDrag(e.pointerId))
   for(const evt of ['pointerup','pointercancel'])window.addEventListener(evt,e=>{
     if(this.stickPointer?.id===e.pointerId)this.clearStick()
     this.cancelDrag(e.pointerId)
     this.firing=false
   })
   for(const [id,sign] of [['rise',1],['descend',-1]]){
     const btn=$(id)
     btn.onpointerdown=e=>{btn.setPointerCapture(e.pointerId);this.lift=sign}
     btn.onlostpointercapture=()=>{if(this.lift===sign)this.lift=0}
   }
   const pad=$('pad')
   function steer(e){
     const {x,y,rim}=this.stickPointer
     const dx=e.clientX-x,dy=e.clientY-y
     const f=Math.max(rim,Math.hypot(dx,dy))
     if(Boolean(dx||dy)!==Boolean(this.stick.x||this.stick.z))this.lastInput=-Infinity
     this.stick={x:dx/f,z:-dy/f}
     pad.firstElementChild.style.transform='translate('+dx*rim/f+'px,'+dy*rim/f+'px)'
   }
   pad.onpointerdown=e=>{
     if(!this.playing||this.stickPointer)return
     const b=pad.getBoundingClientRect()
     if(!(b.width>0&&b.height>0))return
     pad.setPointerCapture(e.pointerId)
     // The toolbar and flight controls have different heights on a phone.
     // Keep the stick under the same finger until it actually lifts.
     this.stickPointer={id:e.pointerId,x:b.left+b.width/2,y:b.top+b.height/2,rim:.34*b.width}
     pad.style.setProperty('--pad-top',b.top+'px')
     pad.classList.add('steering')
     steer.call(this,e)
   }
   pad.onpointermove=e=>{if(this.stickPointer?.id===e.pointerId)steer.call(this,e)}
   pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
     if(!e||e.pointerId===this.stickPointer?.id)this.clearStick()
   }
   $('fire').onpointerdown=e=>{e.preventDefault();this.firing=true;this.shoot()}
 }
 frame(t){
   if(!this.active||!this.state)return
   const dt=this.lastT?Math.min(.09,(t-this.lastT)/1000):.02
   this.lastT=t
   const now=performance.now()
   if(this.placedAt?.ticket&&(now>=this.placedAt.until||!this.canPlace)){
     this.local=null
     this.pending=[]
     this.placedAt=null
   }
   if(this.local)advance(this.local,now)
   this.showSlide(t)
   const seconds=Math.max(0,Math.ceil((this.deadline-now)/1000))
   if(seconds===0&&this.state.phase==='hunt'&&(this.flight||this.drag?.place))this.cancelTool()
   const timer=two(Math.floor(seconds/60))+':'+two(seconds%60)
   if(this.studio?.active)this.studio.clock(timer,this.state.phase)
   if($('time').textContent!==timer){
     $('time').textContent=timer
     $('time').classList.toggle('urgent',seconds<11)
     $('place').hidden=!this.placementAvailable
   }
   if(this.controls){
     this.rotate(axis('ArrowRight','ArrowLeft')*670*dt,axis('ArrowDown','ArrowUp')*480*dt)
     if(this.flight){
       if(!this.flight.direct){
         this.flight.move(axis('KeyD','KeyA')+this.stick.x,axis('KeyW','KeyS')+this.stick.z,
           axis('Space','ShiftLeft')-Number(keys.has('ShiftRight'))+this.lift,dt)
       }
       if(this.drag?.place&&this.drag.moved)this.previewDrag(this.drag)
       this.view.draw(this.local?.state??this.state,this.me.id,this.yaw,this.pitch,dt,t/1000,this.flight)
       return
     }
     if(this.firing||keys.has('KeyF'))this.shoot()
     if(this.playing&&(t-this.lastInput>32||this.jump)){
       this.lastInput=t
       const msg=this.movement()
       if(this.jump&&(this.local?.player??this.me).onGround)this.sound('jump')
       this.jump=false
       this.sendInput(msg)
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
