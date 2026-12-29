import {Game,CHAT_VERSION} from './engine.mjs'
import {maps} from './world.mjs'
import {icon as I} from './icons.mjs'
import {Match} from './match.mjs'
import {CloudRoom,pagesRoot} from './cloud.mjs'
import {Lobby,roles} from './lobby.mjs'
import {RoomChat} from './chat.mjs'
import {practiceSettings,roomCodeError,memberNotice,outcomeText} from './session.mjs'

const $=id=>document.getElementById(id)
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const local=location.protocol==='file:'
const origin=local?'http://localhost:3000':location.origin
if(pagesRoot)window.DUO_PUBLIC=true
const online=!!window.DUO_PUBLIC
let room,solo,ws,cloud,connecting=false,modal='',network=origin
const invitation=code=>(pagesRoot||network+'/')+'?room='+code
let noticeTimer,audio,enabled=true,selectedMap='home'
let practice=practiceSettings()
let nickname='玩家'+Math.floor(1000+Math.random()*9000)
try{
 nickname=localStorage.getItem('nickname')||nickname
 enabled=localStorage.getItem('sound')!=='mute'
 practice=practiceSettings(JSON.parse(localStorage.getItem('practice')))
}catch{}
$('nickname').textContent=nickname
for(const el of document.querySelectorAll('[data-icon]'))el.outerHTML=I(el.dataset.icon)

function soundUI(){
 document.querySelectorAll('.sound').forEach(btn=>{
   btn.innerHTML=I(enabled?'Volume2':'VolumeX')
   btn.title=enabled?'关闭音效':'开启音效'
 })
}
soundUI()
function fullUI(){
 const active=!!document.fullscreenElement
 for(const button of document.querySelectorAll('[data-action="full"]')){
   button.innerHTML=I(active?'Minimize':'Maximize')
   button.title=active?'退出全屏':'全屏'
   button.setAttribute('aria-label',button.title)
 }
}
document.addEventListener('fullscreenchange',fullUI)
fullUI()
// Short original synthesised game effects. No background track.
function sound(name='click'){
 if(!enabled||!audio)return
 if(name==='shoot'){
   // Cache one short burst. A falling bass transient sits under the crack,
   // followed by two softer clicks as the sliding handguard cycles.
   if(!sound.blast){
     const hz=audio.sampleRate
     const buffer=audio.createBuffer(1,Math.ceil(hz*.39),hz)
     const data=buffer.getChannelData(0)
     let bass=0,low=0
     for(let i=0;i<data.length;i++){
       const t=i/hz,noise=Math.random()*2-1
       low+=(noise-low)*(1-Math.exp(-6800/hz))
       bass+=2*Math.PI*(54+173*Math.exp(-t*44))/hz
       const crack=.19*noise*Math.exp(-t*69)+.29*low*Math.exp(-t*18)
       const thud=.2*Math.sin(bass)*Math.exp(-t*19)
       const rack=(t>.137?.065*Math.exp(-80*(t-.137)):0)+(t>.296?.09*Math.exp(-104*(t-.296)):0)
       data[i]=crack+thud+rack*(.52*noise+low)
     }
     sound.blast=buffer
   }
   const source=audio.createBufferSource()
   source.buffer=sound.blast
   source.playbackRate.value=.97+Math.random()*.06
   source.connect(audio.destination)
   source.start()
   return
 }
 const preset={
   click:[610,380,.07,.045],hit:[1230,540,.15,.09],
   start:[320,950,.26,.09],damage:[216,70,.28,.14],change:[490,840,.12,.05],
   win:[350,1300,.52,.1],lose:[300,98,.65,.095],jump:[188,438,.16,.04]
 }[name]
 if(!preset)return
 const [f,to,d,v]=preset
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime
 o.type='triangle'
 o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(to,t+d)
 g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+d)
 o.connect(g).connect(audio.destination);o.start();o.stop(t+d+.025)
}
window.addEventListener('pointerdown',()=>{
 try{audio??=new AudioContext(); if(audio.state==='suspended')audio.resume()}catch{}
},{passive:true})
function toast(text,ms=2300){
 clearTimeout(noticeTimer)
 const notice=$('chatPanel').hidden?$('dialogNotice')||$('notice'):$('notice')
 notice.textContent=text
 notice.hidden=false
 noticeTimer=setTimeout(()=>notice.hidden=true,ms)
}

function screen(id){
 for(const n of ['home','lobby','game'])$(n).hidden=id!==n
 $('backdrop').hidden=id==='game'
}
const round=(name,a,label)=>'<button class="round" title="'+label+'" data-action="'+a+'">'+I(name)+'</button>'
const btn=(a,text,c='gold',icon='')=>'<button class="push '+c+'" data-action="'+a+'">'+(icon?I(icon):'')+text+'</button>'
const dialog=$('dialog')
const screens=document.querySelectorAll('main')
let beforeDialog
function show(kind,title,html,cls=''){
 chat.close()
 if(!modal)beforeDialog=document.activeElement
 modal=kind
 match.menu(true)
 $('notice').hidden=true
 dialog.hidden=false
 const header=title?'<div class="row head"><h2>'+title+'</h2>'+round('X','close','关闭')+'</div>':''
 dialog.innerHTML='<div role="dialog" aria-modal="true" aria-labelledby="dialogTitle" class="panel '+cls+'">'+header+html+'<p id="dialogNotice" class="note" role="status" hidden></p></div>'
 dialog.querySelector('h2').id='dialogTitle'
 const initial=dialog.querySelector('input, .push')||dialog.querySelector('button')
 initial.focus({preventScroll:true})
 for(const main of screens){
   main.inert=true
   main.setAttribute('aria-hidden','true')
 }
}
function dismiss(){
 chat.close()
 if(connecting&&modal==='join'){
   if(cloud)disconnectCloud()
   if(ws){ws.onclose=ws.onmessage=ws.onopen=null;ws.close();ws=null;loading(false)}
 }
 modal=''
 dialog.hidden=true
 dialog.replaceChildren()
 for(const main of screens){
   main.inert=false
   main.removeAttribute('aria-hidden')
 }
 match.menu(false)
 const target=match.active&&room?$('world'):beforeDialog
 target?.focus({preventScroll:true})
 beforeDialog=null
}
function close(){
 if(modal==='end')return
 if(modal==='confirmLeave')return pause()
 dismiss()
}
const errorLine='<p class="formError" id="formError" role="alert" hidden></p>'
function clearError(){
 $('formError').hidden=true
 for(const input of dialog.querySelectorAll('[aria-invalid]'))input.removeAttribute('aria-invalid')
}
function formError(field,text){
 clearError()
 $('formError').textContent=text
 $('formError').hidden=false
 field.setAttribute('aria-invalid','true')
 field.focus()
}
dialog.addEventListener('input',()=>{if($('formError'))clearError()})
function editName(){
 show('name','编辑昵称','<form id="nameForm" novalidate><input class="textInput" maxlength="12" autocomplete="nickname" id="userName" placeholder="输入你的昵称" aria-label="昵称" aria-describedby="formError" required>'+errorLine+btn('save','保存')+'</form>')
 $('userName').value=nickname;$('userName').select()
}
function join(code=''){
 const message=online?(code?'房间号已填好，确认昵称后就能加入。':'输入好友分享的 6 位房间号。'):'与房主打开同一个游戏地址，输入房间号即可加入。'
 const nameField=online?'<label class="field" for="guestName">你的昵称</label><input id="guestName" class="textInput" maxlength="12" autocomplete="nickname" aria-describedby="formError" required>':''
 show('join','加入房间','<p>'+message+'</p><form id="joinForm" novalidate>'+nameField+'<label class="field" for="code">房间号</label><input id="code" class="textInput code" inputmode="numeric" autocomplete="off" aria-describedby="formError" required maxlength="6" pattern="[1-9][0-9]{5}" placeholder="6 位数字">'+errorLine+btn('connect','加入房间','gold','LogIn')+'</form>')
 if(online)$('guestName').value=nickname
 $('code').value=code
 if(!code)$('code').focus()
 $('code').oninput=e=>e.target.value=e.target.value.replace(/\D/g,'')
}
function saveName(field){
 const next=field.value.replace(/[<>]/g,'').trim()
 if(!next){formError(field,'请输入有效昵称');return false}
 nickname=next
 try{localStorage.setItem('nickname',nickname)}catch{}
 $('nickname').textContent=nickname
 return true
}
document.addEventListener('submit',e=>{
 e.preventDefault()
 if(e.target.id==='nameForm'){
   if(saveName($('userName')))close()
 }else if(e.target.id==='joinForm'){
   if(connecting)return
   clearError()
   const problem=roomCodeError($('code').value)
   if(problem)return formError($('code'),problem)
   if(online&&!saveName($('guestName')))return
   connect($('code').value)
 }
})
function rules(){
 const line=(icon,title,desc)=>'<div class="line"><div class="badge">'+I(icon)+'</div><div><h3>'+title+'</h3><p>'+desc+'</p></div></div>'
 show('rules','玩法说明',
 line('Users','组队开局','2–5 人有 1 名猎手，6–8 人有 2 名猎手，其余都是火柴人。房主可添加电脑玩家补位。')+
 line('Box','火柴人先躲 120 秒','拖动小人，松手贴住表面。也可点「摆放」飞到高处。猎手出动后仍能换位置。拖动空白处可 360° 环视，贴墙能横移，跳跃可脱离。')+
 line('Palette','给自己画伪装','点调色盘或按 C，选「场景取色」连续点选多种颜色，返回画室后在身上画。拖空白处旋转，点「应用涂装」保存，换姿势也会保留。')+
 line('Crosshair','猎手有 180 秒搜寻','倒计时结束后才能出发。霰弹枪可同时击中圈内多个目标，障碍物可挡住弹丸。每人每次最多中 1 枪，中 2 枪淘汰。全部淘汰则猎手胜，否则时间到火柴人胜。')+
 line('Chat','联机聊天与观战','按 T 或点聊天，选择全体或同阵营。淘汰后只能与其他淘汰玩家聊天，按 Q / E 或点左右按钮切换队友视角。')+
 '<div class="note">电脑用 WASD 移动，空格跳跃。拖动画面转向，点击锁定鼠标，Esc 释放。左键或 F 射击，Z 放大。1–8 换姿势，0 站立，C 画室，R 自由摆放。<br>触屏用左侧摇杆移动，右侧滑动转向，点按按钮操作。</div>'+btn('close','知道了'),'rules')
}
function pause(){
 if(!room||!['hide','hunt'].includes(room.phase))return
 show('pause','游戏菜单','<p>'+maps[room.map]+' · '+(solo?'人机练习':'房间 '+room.code)+'　倒计时仍在继续</p><div class="ruleActions"><button class="round sound" data-action="sound"></button><button class="round full" data-action="full"></button></div>'+btn('close','继续游戏')+btn('confirmLeave','退出对局','milk','LogOut'))
 soundUI()
 fullUI()
}
function confirmLeave(){
 const warning=solo?'本次练习进度将丢失，练习设置会保留。':'退出后无法重新加入本局。'
 show('confirmLeave','确定退出对局吗？','<p>'+warning+'</p>'+btn('close','取消','milk')+btn('leave','确认退出','red','LogOut'))
}
function stop(){
 chat.reset()
 if(cloud)disconnectCloud()
 if(ws){ws.onclose=ws.onmessage=ws.onopen=null;ws.close();ws=null}
 connecting=false;solo=null;room=null
 dismiss();match.stop();lobby.reset()
 $('notice').hidden=true
 screen('home')
 if(location.search)try{history.replaceState(null,'',location.pathname)}catch{}
}
function startPractice(){
 solo=new Game()
 solo.join('me',nickname)
 solo.command('me',{type:'setup',...practice})
 receive(solo.snapshot('me'))
}
function send(msg){
 if(solo){
   const err=solo.command('me',msg)
   if(err)toast(err)
   if(msg.type!=='input')receive(solo.snapshot('me'))
 }else if(cloud)cloud.send(msg)
 else if(ws?.readyState===1) ws.send(JSON.stringify(msg))
}
function loading(on){
 connecting=on
 for(const el of document.querySelectorAll('#home button,#joinForm input,#joinForm button'))el.disabled=on
 const button=document.querySelector('#joinForm button')||document.querySelector('[data-action="create"]')
 if(on){
   button.dataset.idle=button.innerHTML
   button.innerHTML=I('LoaderCircle','cloudSpin')+(modal==='join'?'正在加入':'正在创建')
 }else if(button.dataset.idle){
   button.innerHTML=button.dataset.idle
   delete button.dataset.idle
 }
}
function disconnectCloud(unloading=false){
 cloud.close(unloading)
 cloud=null
 if(connecting)loading(false)
}
if(online)window.addEventListener('pagehide',()=>{
 if(!cloud)return
 disconnectCloud(true)
 stop()
})
function connect(code){
 if(connecting)return
 const entry=code?{type:'join',name:nickname,code}:{type:'create',name:nickname,map:selectedMap}
 entry.chatVersion=CHAT_VERSION
 if(online){
   loading(true)
   cloud=new CloudRoom(state=>{
     if(connecting){
       loading(false)
       // Keep the document path intact so direct public/index.html loads keep
       // resolving their relative assets when the lobby opens.
       try{history.replaceState(null,'',location.pathname+'?room='+state.code)}catch{}
     }
     receive(state)
   },toast,message=>{
     if(room)stop()
     else disconnectCloud()
     if(modal==='join')formError($('code'),message)
     else toast(message,3600)
   })
   cloud.open(entry)
   return
 }
 loading(true)
 const w=new WebSocket(origin.replace(/^http/,'ws')+'/ws')
 ws=w
 const timeout=setTimeout(()=>{if(connecting&&ws===w)w.close()},6000)
 w.onopen=()=>send(entry)
 w.onmessage=e=>{
   const s=JSON.parse(e.data)
   clearTimeout(timeout)
   if(connecting)loading(false)
   if(s.type==='error'){
     if(!room){w.onclose=null;w.close();ws=null}
     if(modal==='join')formError($('code'),s.message)
     else toast(s.message)
     return
   }
   if(s.invite)network=s.invite
   receive(s)
 }
 w.onclose=()=>{
   clearTimeout(timeout)
   if(connecting)loading(false)
   const wasConnected=!!room
   stop()
   if(wasConnected)toast('连接中断，已返回主菜单')
   else show('disconnected','未连上游戏服务器','<p>多人游戏需要由一台电脑运行房间服务。请在项目目录运行 <b>npm start</b>，再从 <b>http://localhost:3000</b> 打开游戏，同一网络的朋友可以通过房主发来的链接加入。</p>'+btn('practice','人机练习','mint','Gamepad2')+btn('close','返回主菜单','milk'))
 }
}
function end(prev){
 const host=room.id===room.host
 const scores=room.players.map(p=>'<div class="person '+p.role+'">'+I(p.role==='hunter'?'Crosshair':'Box')+'<span>'+safe(p.name)+'</span><b class="mine">'+(p.role==='hunter'?'猎手':p.hp?'存活':'淘汰')+'</b></div>').join('')
 const next=host?btn('start','再来一局','gold','RotateCcw'):'<p class="waiting">等待房主开始下一局</p>'
 const back=host?btn('back',solo?'返回设置':'返回房间','milk'):''
 if(prev?.phase==='end'){
   // Keep the dialog, chat trigger and focused input mounted during departures.
   dialog.querySelector('.roster').innerHTML=scores
   if(host!==(prev.id===prev.host)){
     dialog.querySelector('.waiting, [data-action="start"]').outerHTML=next
     const actions=dialog.querySelector('.ruleActions')
     if(host)actions.insertAdjacentHTML('afterbegin',back)
     else actions.querySelector('[data-action="back"]').remove()
   }
   return
 }
 const winner=room.winner
 const won=winner===room.players.find(p=>p.id===room.id)?.role
 show('end','', '<div class="award">'+I(won?'Trophy':'ShieldCheck')+'</div><h2>'+roles[winner]+'获胜</h2><p>'+outcomeText(room)+'</p><div class="roster">'+scores+'</div>'+next+'<div class="ruleActions">'+back+btn('leave','退出','milk')+'</div>','outcome')
}
function receive(snapshot){
 const prev=room
 room=snapshot
 const change=prev?.phase!==room.phase
 if(change){
    if(!(prev?.phase==='hide'&&room.phase==='hunt'))dismiss()
    $('notice').hidden=true
    if(prev?.phase==='lobby')lobby.reset()
 }
 if(room.phase==='lobby'){
    if(change){match.stop();screen('lobby')}
    lobby.render(room,{solo:!!solo,online,network,queued:cloud?.commands})
    if(solo){
      practice=practiceSettings(room)
      try{localStorage.setItem('practice',JSON.stringify(practice))}catch{}
    }
 }else if(room.phase==='end'){
    if(change){
      match.finish(room)
      sound(room.winner===room.players.find(p=>p.id===room.id)?.role?'win':'lose')
    }
    if(change||room.players.length!==prev.players.length||room.host!==prev.host)end(prev)
 }else{
   if(change&&(room.phase==='hide'||!match.active)){
     screen('game')
     try{match.start(room)}
     catch(e){
       console.error(e);stop()
       show('error','场景载入失败','<p>请使用支持 WebGL 的浏览器，并开启硬件加速。</p>'+btn('close','返回主菜单'))
       return
     }
   }
   match.receive(room)
 }
 if(!solo){
   chat.receive(room)
   const message=memberNotice(prev,room)
   if(message)toast(message,3600)
 }
}
async function copy(text,success){
 try{
   await navigator.clipboard.writeText(text)
 }catch{
   const field=document.createElement('textarea')
   document.body.append(field);field.value=text;field.select()
   const ok=document.execCommand('copy')
   field.remove()
   if(!ok){window.prompt('复制以下内容',text);return}
 }
 toast(success)
}
const match=new Match(send,sound,toast,pause)
const lobby=new Lobby($('lobby'),send)
const chat=new RoomChat(send,on=>{
 if(!match.active)return
 // Stop held inputs immediately on both LAN and public rooms.
 if(on&&match.playing)send({type:'input',forward:0,right:0,yaw:match.yaw,pitch:match.pitch})
 match.menu(on)
})
const actions={
 name:editName,create:()=>connect(),join:()=>join(),practice:startPractice,rules,close,pause,
 confirmLeave,leave:stop, start:()=>send({type:'start'}),back:()=>send({type:'lobby'}),
 more:()=>lobby.adjust(1),less:()=>lobby.adjust(-1),
 role:v=>send({type:'setup',role:v}), map:v=>{if(!solo)selectedMap=v;send({type:'setup',map:v})},
 copy:()=>copy(room.code,'已复制房间号'),invite:()=>copy(invitation(room.code),'邀请链接已复制'),
 skip:()=>send({type:'skip'}),
 sound:()=>{
   enabled=!enabled
   try{localStorage.setItem('sound',enabled?'on':'mute')}catch{}
   soundUI()
 },
 full:async()=>{
   try{
     if(document.fullscreenElement)await document.exitFullscreen()
     else await document.documentElement.requestFullscreen()
   }catch{toast('此浏览器暂不支持全屏')}
 }
}
document.addEventListener('click',e=>{
 if(e.target===$('dialog'))return close()
 const el=e.target.closest('[data-action]')
 if(!el||el.disabled)return
 const {action,value}=el.dataset
 if(!['jump','fire','shape'].includes(action))sound()
 if(actions[action])actions[action](value)
 else match.action(action,value)
})
document.addEventListener('keydown',e=>{
 if(match.studio?.active){match.studio.keydown(e);return}
 if(!modal||modal==='end'){
   const chatting=!chat.panel.hidden
   chat.keydown(e)
   if(chatting||!chat.panel.hidden)return
 }
 if(modal&&e.key==='Tab'){
   const items=dialog.querySelectorAll('input:enabled,button:enabled')
   const first=items[0],last=items[items.length-1]
   if(!dialog.contains(document.activeElement)||document.activeElement===(e.shiftKey?first:last)){
     e.preventDefault()
     const target=e.shiftKey?last:first
     target?.focus()
   }
   return
 }
 if(e.code==='Escape'&&!document.pointerLockElement){
   if(e.repeat)return
   if(modal)close()
   else if(room?.phase==='lobby')stop()
   else if(!match.cancelTool())pause()
 }
})
const code=new URLSearchParams(location.search).get('room')
if(!roomCodeError(code))join(code)
function loop(t){
 requestAnimationFrame(loop)
 if(solo&&['hide','hunt'].includes(solo.phase)){
   solo.tick()
   receive(solo.snapshot('me'))
 }
 match.frame(t)
}
requestAnimationFrame(loop)
