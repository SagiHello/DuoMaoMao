import {Game} from './engine.mjs'
import {maps} from './world.mjs'
import {icon as I} from './icons.mjs'
import {Match} from './match.mjs'
import {CloudRoom,pagesRoot} from './cloud.mjs'

const $=id=>document.getElementById(id)
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const local=location.protocol==='file:'
const origin=local?'http://localhost:3000':location.origin
if(pagesRoot)window.DUO_PUBLIC=true
const online=!!window.DUO_PUBLIC
let room,solo,ws,cloud,connecting=false,modal='',network=origin
const invitation=code=>(pagesRoot||network+'/')+'?room='+code
let noticeTimer,audio,enabled=true,selectedMap='home'
let nickname='玩家'+Math.floor(1000+Math.random()*9000)
try{
 nickname=localStorage.getItem('nickname')||nickname
 enabled=localStorage.getItem('sound')!=='mute'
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
// Short original synthesised game effects. No background track.
function sound(name='click'){
 if(!enabled||!audio)return
 const preset={
   click:[610,380,.07,.045],shoot:[430,42,.17,.14],hit:[1230,540,.15,.09],
   start:[320,950,.26,.09],damage:[216,70,.28,.14],change:[490,840,.12,.05],
   win:[350,1300,.52,.1],lose:[300,98,.65,.095],jump:[188,438,.16,.04]
 }[name]
 if(!preset)return
 const [f,to,d,v]=preset
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime
 o.type=name==='shoot'?'sawtooth':'triangle'
 o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(to,t+d)
 g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+d)
 o.connect(g).connect(audio.destination);o.start();o.stop(t+d+.025)
}
window.addEventListener('pointerdown',()=>{
 try{audio??=new AudioContext(); if(audio.state==='suspended')audio.resume()}catch{}
},{passive:true})
function toast(text,ms=2300){
 clearTimeout(noticeTimer)
 $('notice').textContent=text;$('notice').hidden=false
 noticeTimer=setTimeout(()=>$('notice').hidden=true,ms)
}

function screen(id){
 for(const n of ['home','lobby','game'])$(n).hidden=id!==n
 $('backdrop').hidden=id==='game'
}
const round=(name,a,label)=>'<button class="round" title="'+label+'" data-action="'+a+'">'+I(name)+'</button>'
const btn=(a,text,c='gold',icon='')=>'<button class="push '+c+'" data-action="'+a+'">'+(icon?I(icon):'')+text+'</button>'
function show(kind,title,html,cls=''){
 modal=kind
 match.menu(true)
 $('dialog').hidden=false
 $('dialog').innerHTML='<div role="dialog" aria-modal="true" class="panel '+cls+'">'+(title?'<div class="row head"><h2>'+title+'</h2>'+round('X','close','关闭')+'</div>':'')+html+'</div>'
}
function close(){
 if(modal==='end')return
 if(cloud&&connecting&&modal==='join')disconnectCloud()
 modal=''
 $('dialog').hidden=true
 $('dialog').replaceChildren()
 match.menu(false)
}
function editName(){
 show('name','编辑昵称','<form id="nameForm"><input class="textInput" maxlength="12" autocomplete="nickname" id="userName" placeholder="输入你的昵称" aria-label="昵称" required>'+btn('save','保存')+'</form>')
 $('userName').value=nickname;$('userName').select()
}
function join(code=''){
 const message=online?(code?'房间号已填好，确认昵称后就能加入。':'输入好友分享的 6 位房间号。'):'与房主打开同一个游戏地址，输入房间号即可加入。'
 const nameField=online?'<label class="field" for="guestName">你的昵称</label><input id="guestName" class="textInput" maxlength="12" autocomplete="nickname" required>':''
 show('join','加入房间','<p>'+message+'</p><form id="joinForm">'+nameField+'<label class="field" for="code">房间号</label><input id="code" class="textInput code" inputmode="numeric" autocomplete="off" required maxlength="6" pattern="[0-9]{6}" placeholder="6 位数字">'+btn('connect','加入房间','gold','LogIn')+'</form>')
 if(online)$('guestName').value=nickname
 $('code').value=code
 if(!code)$('code').focus()
 $('code').oninput=e=>e.target.value=e.target.value.replace(/\D/g,'')
}
function saveName(value){
 const next=value.trim().replace(/[<>]/g,'').trim()
 if(!next){toast('请输入有效昵称');return false}
 nickname=next
 try{localStorage.setItem('nickname',nickname)}catch{}
 $('nickname').textContent=nickname
 return true
}
document.addEventListener('submit',e=>{
 e.preventDefault()
 if(e.target.id==='nameForm'){
   if(saveName($('userName').value))close()
 }else if(e.target.id==='joinForm'){
   if(online&&!saveName($('guestName').value))return
   connect($('code').value)
 }
})
function rules(){
 const line=(icon,title,desc)=>'<div class="line"><div class="badge">'+I(icon)+'</div><div><h3>'+title+'</h3><p>'+desc+'</p></div></div>'
 show('rules','玩法说明',
 line('Users','组队开局','2–5 人有 1 名猎手，6–8 人有 2 名猎手，其余都是火柴人。房主可添加电脑玩家补位。')+
 line('Box','火柴人有 120 秒躲藏','从 8 种形状中选择伪装，用取色器匹配周围的颜色。跳上家具或藏到桌下，变身时要留出足够空间。')+
 line('Crosshair','猎手有 180 秒搜寻','倒计时结束后猎手才能行动。同一名火柴人累计中 2 枪就会被淘汰。全员被找到则猎手获胜，时间耗尽时只要有人存活，火柴人就赢。')+
 '<div class="note">电脑用 WASD 移动，空格跳跃。拖动画面转向，点击锁定鼠标，Esc 释放。左键或 F 射击，1–8 变身，0 还原，C 选色。<br>触屏用左侧摇杆移动，右侧滑动转向，点按按钮操作。</div>'+btn('close','知道了'),'rules')
}
function pause(){
 if(!room||!['hide','hunt'].includes(room.phase))return
 show('pause','游戏菜单','<p>'+maps[room.map]+' · '+(solo?'人机练习':'房间 '+room.code)+'　倒计时仍在继续</p><div class="ruleActions"><button class="round sound" data-action="sound"></button>'+round('Maximize','full','全屏')+'</div>'+btn('close','继续游戏')+btn('leave','退出对局','milk','LogOut'))
 soundUI()
}
function stop(){
 if(cloud)disconnectCloud()
 if(ws){ws.onclose=ws.onmessage=ws.onopen=null;ws.close();ws=null}
 connecting=false;solo=null;room=null
 modal='';close();match.stop()
 screen('home')
 if(location.search)try{history.replaceState(null,'',location.pathname)}catch{}
}
function startPractice(){
 solo=new Game()
 solo.join('me',nickname)
 solo.command('me',{type:'setup',role:'hider',map:selectedMap,bots:3})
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
function disconnectCloud(){
 cloud.close()
 cloud=null
 if(connecting)loading(false)
}
if(online)window.addEventListener('pagehide',()=>{if(cloud)stop()})
function connect(code){
 if(connecting)return
 const entry=code?{type:'join',name:nickname,code}:{type:'create',name:nickname,map:selectedMap}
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
     toast(message,3600)
   })
   cloud.open(entry)
   return
 }
 connecting=true
 const w=new WebSocket(origin.replace(/^http/,'ws')+'/ws')
 ws=w
 const timeout=setTimeout(()=>{if(connecting&&ws===w)w.close()},6000)
 w.onopen=()=>send(entry)
 w.onmessage=e=>{
   const s=JSON.parse(e.data)
   clearTimeout(timeout);connecting=false
   if(s.type==='error'){
     if(!room){w.onclose=null;w.close();ws=null}
     toast(s.message);return
   }
   if(s.invite)network=s.invite
   receive(s)
 }
 w.onclose=()=>{
   clearTimeout(timeout)
   const wasConnected=!!room
   stop()
   if(wasConnected)toast('连接中断，已返回主菜单')
   else show('disconnected','未连上游戏服务器','<p>多人游戏需要由一台电脑运行房间服务。请在项目目录运行 <b>npm start</b>，再从 <b>http://localhost:3000</b> 打开游戏，同一网络的朋友可以通过房主发来的链接加入。</p>'+btn('practice','人机练习','mint','Gamepad2')+btn('close','返回主菜单','milk'))
 }
}
const roles={hider:'火柴人',hunter:'猎手',random:'随机'}
const previews={home:'assets/home.jpg',garage:'assets/garage.jpg',gallery:'assets/gallery.jpg',studio:'assets/studio.jpg'}
function lobby(){
 const {players,bots,map,role,id,host,code}=room
 const mine=host===id,n=players.length,h=n>5?2:1
 const disabled=mine?'':' disabled'
 const step=(a,icon,title,off)=>'<button title="'+title+'" class="round" data-action="'+a+'" '+(off?'disabled':disabled)+'>'+I(icon)+'</button>'
 const mapCards=Object.keys(maps).map(m=>'<button data-action="map" data-value="'+m+'" class="map '+(map===m?'chosen':'')+'" '+disabled+'><img src="'+previews[m]+'" alt=""><span>'+maps[m]+'</span>'+(m===map?I('Check'):'')+'</button>').join('')
 const people=Array.from({length:8},(_,i)=>{
    const p=players[i]
    return p?'<div class="person '+(p.id===id?'me':'')+'">'+(p.id===host?I('Crown','crown'):I(p.bot?'Bot':'UserRound'))+'<span>'+safe(p.name)+'</span>'+(id===p.id?'<b class="mine">我</b>':'')+'</div>':'<div class="person empty">'+I('Plus')+'</div>'
 }).join('')
 const personCount='<div class="values"><h3>'+I('Bot')+'电脑玩家</h3><div class="stepper row">'+step('less','Minus','减少电脑玩家',bots<=(solo?1:0))+bots+step('more','Plus','添加电脑玩家',n===8)+'</div></div>'
 const split='<div class="breakdown"><div class="team row">'+I('Crosshair')+'猎手 × '+h+'</div><div class="team hide row">'+I('Box')+'火柴人 × '+(n-h)+'</div></div>'
 const settings=solo?
   '<h3>'+I('UserRound')+'选择身份</h3><div class="pickers">'+Object.entries(roles).map(([r,v])=>'<button data-action="role" data-value="'+r+'" class="'+(role===r?'selected':'')+'">'+I(r==='hunter'?'Crosshair':r==='hider'?'Box':'Shuffle')+v+'</button>').join('')+'</div>'+personCount+'<div class="note">练习时可提前结束躲藏阶段，立即开始搜寻。</div>'+split:
   '<h3>'+I('Users')+'房间成员<span>'+n+' / 8</span></h3><div class="roster">'+people+'</div>'+personCount+split
 const invite=solo?'<span class="note">躲藏 120 秒　·　搜寻 180 秒</span>':online?
   '<button data-action="invite" class="push milk cloudInvite">'+I('Link')+'复制邀请链接</button>':
   '<button data-action="invite" class="invite" title="复制邀请链接"><span>邀请同一网络的好友加入</span><b>'+I('Link')+safe(network)+'/ '+I('Copy')+'</b></button>'
 const header=solo?'人机练习':'联机房间'
 const codeBtn=solo?'':'<button class="roomcode row" title="复制房间号" data-action="copy">房间号 <strong>'+code+'</strong>'+I('Copy')+'</button>'
 $('lobby').innerHTML='<div class="panel room"><div class="row head"><div class="row"><h2>'+header+'</h2>'+codeBtn+'</div>'+round('X','leave','退出房间')+'</div><div class="roommain"><div><h3>'+I('Map')+'游戏场景</h3><div class="mapgrid">'+mapCards+'</div></div><div class="settings">'+settings+'</div></div><div class="row bottom">'+invite+(mine?btn('start',solo?'开始练习':'开始游戏','gold','Play'):'<div class="note">等待房主开始游戏</div>')+'</div></div>'
}
function end(){
 const winner=room.winner
 const won=winner===room.players.find(p=>p.id===room.id)?.role
 const host=room.id===room.host
 const scores=room.players.map(p=>'<div class="person '+p.role+'">'+I(p.role==='hunter'?'Crosshair':'Box')+'<span>'+safe(p.name)+'</span><b class="mine">'+(p.role==='hunter'?'猎手':p.hp?'存活':'淘汰')+'</b></div>').join('')
 show('end','', '<div class="award">'+I(won?'Trophy':'ShieldCheck')+'</div><h2>'+roles[winner]+'获胜</h2><p>'+(winner==='hunter'?'所有火柴人都被淘汰了':'还有火柴人藏得好好的')+'</p><div class="roster">'+scores+'</div>'+(host?btn('start','再来一局','gold','RotateCcw'):'<p>等待房主开始下一局</p>')+'<div class="ruleActions">'+(host?btn('back','返回房间','milk'):'')+btn('leave','退出','milk')+'</div>','outcome')
}
function receive(snapshot){
 const prev=room
 room=snapshot
 const change=prev?.phase!==room.phase
 if(change){modal='';close();$('notice').hidden=true}
 if(room.phase==='lobby'){
    if(change){match.stop();screen('lobby')}
    if(change||!cloud||JSON.stringify(prev)!==JSON.stringify(room))lobby()
 }else if(room.phase==='end'){
    if(change){
      match.finish(room)
      sound(room.winner===room.players.find(p=>p.id===room.id)?.role?'win':'lose')
    }
    if(change||room.players.length!==prev?.players.length)end()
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
const actions={
 name:editName,create:()=>connect(),join:()=>join(),practice:startPractice,rules,close,pause,
 leave:stop, start:()=>send({type:'start'}),back:()=>send({type:'lobby'}),
 more:()=>send({type:'setup',bots:room.bots+1}),less:()=>send({type:'setup',bots:room.bots-1}),
 role:v=>send({type:'setup',role:v}), map:v=>{selectedMap=v;send({type:'setup',map:v})},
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
document.addEventListener('fullscreenchange',()=>{
 for(const button of document.querySelectorAll('.full')){
   button.innerHTML=I(document.fullscreenElement?'Minimize':'Maximize')
   button.title=document.fullscreenElement?'退出全屏':'全屏'
 }
})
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
 if(e.code==='Escape'&&!document.pointerLockElement){
   if(modal)close()
   else if(room?.phase==='lobby')stop()
   else if(!match.cancelTool())pause()
 }
})
const code=new URLSearchParams(location.search).get('room')
if(/^\d{6}$/.test(code))join(code)
function loop(t){
 requestAnimationFrame(loop)
 if(solo&&['hide','hunt'].includes(solo.phase)){
   solo.tick()
   receive(solo.snapshot('me'))
 }
 match.frame(t)
}
requestAnimationFrame(loop)
