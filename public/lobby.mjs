import { maps } from './world.mjs'
import { icon as I } from './icons.mjs'

export const roles = {hider:'火柴人', hunter:'猎手', random:'随机'}
const previews = {home:'assets/home.jpg', garage:'assets/garage.jpg', gallery:'assets/gallery.jpg', studio:'assets/studio.jpg'}

// Only fixed application strings go into this template. Names, codes and LAN
// addresses from the server are assigned via textContent.
function panel(solo,online){
  const cards=Object.keys(maps).map(key=>
    `<button class="map" data-action="map" data-value="${key}">
       <img src="${previews[key]}" alt=""><span>${maps[key]}</span>${I('Check')}
     </button>`).join('')
  const pickers=Object.entries(roles).map(([key,label])=>
    `<button data-action="role" data-value="${key}">${I(key==='hunter'?'Crosshair':key==='hider'?'Box':'Shuffle')}${label}</button>`).join('')
  const settings=solo?
    `<h3>${I('UserRound')}选择身份</h3><div class="pickers">${pickers}</div>`:
    `<h3>${I('Users')}房间成员<span class="memberCount"></span></h3>
     <div class="roster">${'<div class="person empty"></div>'.repeat(8)}</div>`
  const invite=solo?'<span class="note">躲藏 120 秒　·　搜寻 180 秒</span>':online?
    `<button data-action="invite" class="push milk cloudInvite">${I('Link')}复制邀请链接</button>`:
    `<button data-action="invite" class="invite" title="复制邀请链接"><span>邀请同一网络的好友加入</span>
       <b>${I('Link')}<span class="lanAddress"></span>${I('Copy')}</b></button>`
  return `<div class="panel room">
    <div class="row head">
      <div class="row"><h2>${solo?'人机练习':'联机房间'}</h2>
        ${solo?'':`<button class="roomcode row" title="复制房间号" data-action="copy">房间号 <strong></strong>${I('Copy')}</button>`}
      </div>
      <button class="round" title="${solo?'返回主菜单':'退出房间'}" data-action="leave">${I('X')}</button>
    </div>
    <div class="roommain">
      <div>
        <h3>${I('Map')}游戏场景<span class="ownerHint" hidden>由房主设置场景与电脑玩家</span></h3>
        <div class="mapgrid">${cards}</div>
      </div>
      <div class="settings">
        ${settings}
        <div class="values">
          <h3>${I('Bot')}电脑玩家</h3>
          <div class="stepper row">
            <button class="round" title="减少电脑玩家" data-action="less">${I('Minus')}</button>
            <output aria-label="电脑玩家数量"></output>
            <button class="round" title="添加电脑玩家" data-action="more">${I('Plus')}</button>
          </div>
        </div>
        ${solo?'<div class="note">练习时可提前结束躲藏阶段，立即开始搜寻。</div>':''}
        <div class="breakdown">
          <div class="team row">${I('Crosshair')}<span></span></div>
          <div class="team hide row">${I('Box')}<span></span></div>
        </div>
      </div>
    </div>
    <div class="row bottom">
      ${invite}
      <button class="push gold" data-action="start">${I('Play')}${solo?'开始练习':'开始游戏'}</button>
      <div class="note waiting" hidden>等待房主开始游戏</div>
    </div>
  </div>`
}

function text(el,value){
  const next=String(value)
  if(el.textContent!==next)el.textContent=next
}

export class Lobby {
  constructor(root,send){
    this.root=root
    this.send=send
    this.lanTargets=[]
  }

  reset(){
    if(this.room)this.root.replaceChildren()
    this.room=null
    this.lanTargets=[]
  }

  render(room,{solo=false,online=false,network='',queued}={}){
    if(!this.room||this.solo!==solo||this.online!==online||this.room.id!==room.id||this.room.code!==room.code){
      this.lanTargets=[]
      this.root.innerHTML=panel(solo,online)
    }
    Object.assign(this,{room,solo,online,network})
    this.mine=room.id===room.host
    this.min=solo?1:0
    this.max=8-(room.players.length-room.bots)
    this.bots=room.bots
    if(!this.mine||solo){
      this.lanTargets=[]
    }else if(queued){
      // CloudRoom serializes requests. This response acknowledges the last
      // batch, but clicks made during the round trip are still in its queue.
      for(const msg of queued){
        if(msg.type!=='setup'||msg.bots===undefined)continue
        // Keep a newly joined human's seat. Clamp only unsent commands, never
        // the server snapshot or a request already in flight.
        if(msg.bots>this.max)msg.bots=this.max
        this.bots=msg.bots
      }
    }else{
      // The LAN server responds to each setup in order. A human joining can
      // displace a bot and invalidate a request for the previously free slot.
      this.lanTargets=this.lanTargets.filter(n=>n<=this.max)
      if(this.lanTargets[0]===room.bots)this.lanTargets.shift()
      if(this.lanTargets.length)this.bots=this.lanTargets[this.lanTargets.length-1]
    }
    this.paint()
  }

  adjust(step){
    if(!this.room||!this.mine)return
    const target=Math.max(this.min,Math.min(this.max,this.bots+step))
    if(target===this.bots)return
    this.bots=target
    if(!this.solo&&!this.online)this.lanTargets.push(target)
    this.paint()
    this.send({type:'setup',bots:target})
  }

  paint(){
    const {root,room,bots,mine}=this
    const find=s=>root.querySelector(s)
    const n=room.players.length-room.bots+bots
    const hunters=n>5?2:1
    find('.ownerHint').hidden=mine
    find('[data-action="start"]').hidden=!mine
    find('.waiting').hidden=mine
    for(const button of root.querySelectorAll('.map,.pickers button')){
      const isMap=button.dataset.action==='map'
      const selected=button.dataset.value===(isMap?room.map:room.role)
      button.classList.toggle(isMap?'chosen':'selected',selected)
      button.setAttribute('aria-pressed',String(selected))
      button.disabled=!mine
    }
    find('[data-action="less"]').disabled=!mine||bots<=this.min
    find('[data-action="more"]').disabled=!mine||bots>=this.max
    text(find('.stepper output'),bots)
    text(find('.team span'),'猎手 × '+hunters)
    text(find('.team.hide span'),'火柴人 × '+(n-hunters))
    if(this.solo)return
    text(find('.roomcode strong'),room.code)
    if(!this.online)text(find('.lanAddress'),this.network+'/')
    text(find('.memberCount'),n+' / 8')
    // Preserve the positions of all human players. Pending bots get a neutral
    // placeholder until the server returns their actual names.
    let seen=0
    const players=room.players.filter(p=>!p.bot||++seen<=bots)
    while(players.length<n)players.push({bot:true,name:'电脑玩家'})
    root.querySelectorAll('.roster .person').forEach((slot,i)=>{
      const p=players[i]
      const me=p?.id===room.id
      const kind=!p?'Plus':p.id===room.host?'Crown':p.bot?'Bot':'UserRound'
      const key=kind+(me?'-me':'')
      if(slot.dataset.kind!==key){
        slot.dataset.kind=key
        slot.className='person'+(!p?' empty':me?' me':'')
        slot.innerHTML=I(kind,kind==='Crown'?'crown':'')+(p?'<span></span>':'')+(me?'<b class="mine">我</b>':'')
      }
      if(p)text(slot.querySelector('span'),p.name)
    })
  }
}
