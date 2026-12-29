import { world, shapes, standing } from './world.mjs';
import { detailBoxes, floorTile } from './surfaces.mjs';
import { validPaint } from './paint.mjs';
import { coverage } from './camouflage.mjs';
import { X,Z,Y,EPS,size,hunterSize,nearby,fits,lowFloor,sceneRay,headCenter,changePose,placement,releasePoint,supportFace,restoreSupport,poseBounds,bodyYaw } from './space.mjs';
import {direction,scaled} from './contact.mjs';
import { scatter } from './shotgun.mjs';

export const HIDE_MS = 120000, HUNT_MS = 180000, SHOT_MS = 500;
export const CHAT_LIMIT = 80, CHAT_COOLDOWN = 800, CHAT_HISTORY = 30;
export const CHAT_VERSION = 2;

// Messages are single-line plain text. Keep emoji joiners and count Unicode
// code points, not UTF-16 code units. Reject invisible-only submissions.
export function cleanChat(value) {
  if (typeof value!=='string') return '';
  const text=value.replace(/[\s\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ud800-\udfff]+/gu,' ').trim();
  return /[^\s\u200c\u200d\ufe0f]/u.test(text)?text:'';
}

// A private channel is valid for one side of one round. The server decides
// membership at send time and checks the viewer again at delivery time.
function visibleChat(game,me,after,version) {
  const entries=[];
  for (const m of game.chat) {
    if (m.id<=after || (m.audience&&!m.audience.includes(me.id))) continue;
    const channel=m.channel??'all'; // 1.1 checkpoints held only public messages.
    if ((channel==='dead')!==(me.hp===0)) continue;
    if (channel!=='all'&&(game.phase==='lobby'||m.round!==game.round)) continue;
    // Legacy clients would label a private message as public and could
    // accidentally reply to the entire room. Never send them team chat.
    if (channel==='team'&&(m.role!==me.role||version!==CHAT_VERSION)) continue;
    const {id,from,name,text}=m;
    const entry={id,from,name,text};
    if (version===CHAT_VERSION) entry.channel=channel;
    entries.push(entry);
  }
  return entries;
}

const MAPS = ['home','garage','gallery','studio'];
const BOT_NAMES = ['橘子','小麦','薄荷','可乐','阿布','小熊','山竹'];
const EYE = 1.48, GRAVITY = 17;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const validColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const distance = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
// An ordered cloud event may be replayed by another Worker before its snapshot
// is saved. Give the game simulation the same draws on each replay. Session
// credentials and room codes are generated separately by the server.
let random = Math.random;
export function withEventSeed(seed, run) {
  const previous=random;
  random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  try { return run(); }
  finally { random=previous; }
}
const randomOf = items => items[Math.floor(random()*items.length)];
const shuffled = items => {
  const result = [...items];
  for (let i=result.length-1; i>0; i--) {
    const j=Math.floor(random()*(i+1));
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
};
const clearInput = () => ({forward:0,right:0,jump:false,at:-Infinity});

function player(id,name,bot=false) {
  return { id,name,bot,role:'',x:0,y:0,z:0,yaw:0,pitch:0,hp:2,shape:-1,
    color:'#ffffff',moving:false,vy:0,onGround:true,input:clearInput(),lastShot:-Infinity };
}

// All positions in the simulation are feet positions. Level solids are centered.
function obstacle({x,y,z,w,h,d,color}) {
  return {x0:x-w/2,x1:x+w/2,y0:y-h/2,y1:y+h/2,z0:z-d/2,z1:z+d/2,color};
}

// On a wall the horizontal distance into the surface becomes distance up
// it. Direct placement points the camera into the wall, so W used to
// produce a zero vector. Looking away and walking out still lets go.
function slide(p,boxes,dx,dz){
  const pose=size(p),n=p.normal||direction(p.pin)
  let across,along
  if(p.pin==='y-'){
    across={x:dx,y:-dx*n.x/n.y,z:0}
    along={x:0,y:-dz*n.z/n.y,z:dz}
  }else{
    const h=Math.hypot(n.x,n.z),x=n.x/h,z=n.z/h
    const facing=x*Math.sin(p.yaw)+z*Math.cos(p.yaw)
    const up=-(x*dx+z*dz),side=z*dx-x*dz
    if(facing<0&&up< -EPS)return false
    across={x:z*side,y:0,z:-x*side}
    along={x:-x*n.y*up,y:h*up,z:-z*n.y*up}
  }
  const travel=scaled(across,along,1)
  const attempt=step=>{
    if(!fits(boxes,p.x,p.y,p.z,pose,step))return 'blocked'
    const next=scaled(p,step,1)
    if(!supportFace(boxes,{...p,...next},pose))return 'edge'
    Object.assign(p,next)
    p.moving=true
    return 'moved'
  }
  const result=attempt(travel)
  if(result!=='blocked')return result==='moved'
  // Still accept a diagonal's free component against a shelf or trim.
  for(const step of [across,along]){
    if(Math.hypot(step.x,step.y,step.z)>EPS&&attempt(step)==='moved')return true
  }
  return true
}

// A pose can fit on a small ledge or between two props where turning or
// swinging a limb is impossible. Keep its actual heading and sweep that
// same pose out, with gravity. Never snap to a distant walkable position.
function moveTight(p,boxes,dx,dz,dt){
  const s=size(p)
  function sweep(axis,amount){
    if(!amount)return 0
    const step={x:0,y:0,z:0}
    const clear=d=>{
      step[axis]=d
      return fits(boxes,p.x,p.y,p.z,s,step)
    }
    let accepted=amount
    if(!clear(amount)){
      if(!clear(Math.sign(amount)*Math.min(.00001,Math.abs(amount))))return 0
      let stop=amount
      accepted=0
      for(let i=0;i<18&&Math.abs(accepted-stop)>2*EPS;i++){
        const mid=(accepted+stop)/2
        if(clear(mid))accepted=mid
        else stop=mid
      }
    }
    p[axis]+=accepted
    return accepted
  }
  const x=sweep('x',dx),z=sweep('z',dz)
  p.moving=Math.abs(x)+Math.abs(z)>EPS
  if(p.input.jump&&p.onGround)p.vy=Math.sqrt(2*GRAVITY*1.15)
  p.input.jump=false
  const dy=p.vy*dt-GRAVITY*dt*dt/2
  const blocked=sweep('y',dy)!==dy
  // A swept envelope near the corner of a curved prop can stop early.
  // Verify support at the new position before declaring a landing.
  p.onGround=blocked&&dy<0&&!fits(boxes,p.x,p.y,p.z,s,{x:0,y:-.0001,z:0})
  const headHit=blocked&&dy>0
  p.vy=headHit||p.onGround?0:p.vy-GRAVITY*dt
  if(!headHit&&fits(boxes,p.x,p.y,p.z,shapes[p.shape]||standing)){
    delete p.tight
    if(p.moving)p.bodyYaw=p.yaw
  }
}

// Sweep each axis separately, so even a thin shelf can stop a fast fall and
// diagonal movement slides along furniture. A transformation uses the same bounds.
function move(p,boxes,dx,dz,dt) {
  if((p.placementId||p.pin||p.tight)&&p.onGround&&!dx&&!dz&&!p.input.jump){
    p.moving=false
    return
  }
  if(p.role==='hider'&&(p.pin||p.tight)){
    p.moving=false;
    if(p.pin){
      if(!p.input.jump&&p.pin!=='y+'&&slide(p,boxes,dx,dz))return;
      if(p.pin==='y-')p.input.jump=false;
      // Give a wall jump enough space to turn, but never teleport across
      // the coarse bounding boxes of curved furniture to find that space.
      if(p.input.jump&&p.pin!=='y+'){
        const point=releasePoint(boxes,p)
        if(point&&Math.hypot(point.x-p.x,point.y-p.y,point.z-p.z)<=.06)Object.assign(p,point)
        else{
          // A tapered surface may widen above us. Give the jump a small
          // outward step with the fixed pose, even without room to turn.
          const n=p.normal||direction(p.pin),push=Math.min(dt*2.35,.03)
          const travel={x:n.x*push,y:0,z:n.z*push}
          if(fits(boxes,p.x,p.y,p.z,size(p),travel))Object.assign(p,scaled(p,travel,1))
        }
      }
      delete p.pin;delete p.normal;
      if(!fits(boxes,p.x,p.y,p.z,shapes[p.shape]||standing))p.tight=true
    }
    if(p.tight)return moveTight(p,boxes,dx,dz,dt)
  }
  const s=size(p), rx=s.w/2, rz=s.d/2;
  if (p.role==='hider') {
    boxes=nearby(boxes,p.x,p.z);
    // Cross small seams and rugs without snapping through a low overhang.
    if(p.onGround&&(dx||dz)&&!p.input.jump){
      let step=p.y;
      for(const b of boxes){
        if(b.y1<=p.y||b.y1>p.y+.05)continue;
        if(p.x+dx+rx>b.x0&&p.x+dx-rx<b.x1&&p.z+dz+rz>b.z0&&p.z+dz-rz<b.z1)step=Math.max(step,b.y1);
      }
      if(step>p.y&&fits(boxes,p.x,step,p.z,s)&&fits(boxes,p.x+dx,step,p.z+dz,s))p.y=step;
    }
  }
  let x=clamp(p.x+dx,-X+rx,X-rx),z=clamp(p.z+dz,-Z+rz,Z-rz);
  if (dx) for (const b of boxes) {
    if (p.y+s.h<=b.y0+EPS || p.y>=b.y1-EPS || p.z+rz<=b.z0+EPS || p.z-rz>=b.z1-EPS) continue;
    if (p.x+rx<=b.x0+EPS && x+rx>b.x0) x=b.x0-rx;
    if (p.x-rx>=b.x1-EPS && x-rx<b.x1) x=b.x1+rx;
  }
  if (dz) for (const b of boxes) {
    if (p.y+s.h<=b.y0+EPS || p.y>=b.y1-EPS || x+rx<=b.x0+EPS || x-rx>=b.x1-EPS) continue;
    if (p.z+rz<=b.z0+EPS && z+rz>b.z0) z=b.z0-rz;
    if (p.z-rz>=b.z1-EPS && z-rz<b.z1) z=b.z1+rz;
  }
  p.moving=Math.abs(x-p.x)+Math.abs(z-p.z)>EPS;
  if(p.moving&&p.role==='hider'&&!p.bot)p.bodyYaw=p.yaw;
  p.x=x; p.z=z;
  if (p.input.jump && p.onGround) p.vy=Math.sqrt(2*GRAVITY*1.15);
  p.input.jump=false;
  let y=p.y+p.vy*dt-GRAVITY*dt*dt/2;
  p.vy-=GRAVITY*dt;
  let floor=0,ceiling=Y;
  for (const b of boxes) {
    if (x+rx<=b.x0+EPS || x-rx>=b.x1-EPS || z+rz<=b.z0+EPS || z-rz>=b.z1-EPS) continue;
    if (p.y>=b.y1-EPS) floor=Math.max(floor,b.y1);
    if (p.y+s.h<=b.y0+EPS) ceiling=Math.min(ceiling,b.y0);
  }
  p.onGround=y<=floor;
  if (p.onGround) y=floor;
  if (y+s.h>ceiling) { y=ceiling-s.h; p.vy=0; }
  p.y=y;
  // At a ledge the walking envelope may touch a prop while the actual
  // limbs are still in mid-air. Keep falling at the current speed until
  // the fixed pose makes contact, including between stacked shelves.
  if(p.placementId&&p.onGround&&floor>EPS&&
     fits(boxes,x,y,z,poseBounds(s,bodyYaw(p)),{x:0,y:-.0001,z:0})){
    p.tight=true
    p.onGround=false
  }else if(p.onGround)p.vy=0
}

function fire(game,p,now) {
  if (game.phase!=='hunt'||p.role!=='hunter'||!p.hp||now-p.lastShot<SHOT_MS) return;
  p.lastShot=now;
  const shot={seq:++game.sequence,id:p.id,x:p.x,y:p.y+EYE,z:p.z,yaw:p.yaw,pitch:p.pitch,at:now};
  const victims=scatter(shot,game.boxes,game.players.values());
  game.shots.push(shot);
  for (const victim of victims) {
    victim.hp--;
    if (!victim.hp) {victim.moving=false;victim.vy=0;}
    else if (victim.bot) {
      if(fits(game.boxes,victim.x,victim.y,victim.z,standing)){
        victim.shape=-1;
        setGoal(game,victim,true);
      }
    }
  }
  if (victims.length) game.checkWin();
}

// Static level navigation graph. Adjacent half-metre grid points are closer
// than the width of a player so the full edge is guaranteed to be clear.
const levels=new Map();
function level(map) {
  if (levels.has(map)) return levels.get(map);
  const {solids,objects}=world(map);
  const boxes=solids.map(obstacle),details=detailBoxes(map);
  // A picked colour can belong to a cushion, picture, or individual plank.
  // Navigation solids omit these details and physics merges the floor tiles.
  const colors=[...details.filter(b=>!b.mergedFloor),...objects.filter(o=>o.shell||floorTile(o)).map(obstacle)]
    .filter(b=>validColor(b.color))
    .map(({x0,x1,y0,y1,z0,z1,color})=>({x0,x1,y0,y1,z0,z1,rgb:parseInt(color.slice(1),16)}));
  const grid=new Map();
  for (let i=-19;i<=19;i++) for (let j=-15;j<=15;j++) {
    const x=i/2,z=j/2;
    if (!fits(boxes,x,0,z,hunterSize)) continue;
    let cover=0,near=1.5,color;
    for (const b of boxes) {
      if (b.y0>1.2 || b.y1<.2) continue;
      const dist=Math.hypot(Math.max(0,b.x0-x,x-b.x1),Math.max(0,b.z0-z,z-b.z1));
      if (dist<.92) cover+=.45;
      if (validColor(b.color)&&dist<near) {near=dist; color=b.color;}
    }
    const node={x,z,color,cover:Math.min(cover,3)+(Math.abs(i)===19?1:0)+(Math.abs(j)===15?1:0),edges:[]};
    for (const key of [(i-1)*100+j,i*100+j-1]) {
      const prev=grid.get(key);
      if (prev) {prev.edges.push(node);node.edges.push(prev);}
    }
    grid.set(i*100+j,node);
  }
  const data={boxes:details,walk:boxes,colors,nodes:[...grid.values()]};
  levels.set(map,data);
  return data;
}
function closest(nodes,p) {
  let best,dist=Infinity;
  for (const n of nodes) {
    const d=distance(n,p);
    if (d<dist) {best=n;dist=d;}
  }
  return best;
}
function setGoal(game,p,hide) {
  const start=closest(game.nodes,p);
  const queue=[start],parents=new Map([[start,null]]);
  let best=-Infinity,goal=start;
  const nearby=[...game.players.values()].filter(q=>q!==p && q.hp);
  for (let i=0;i<queue.length;i++) {
    const n=queue[i];
    for (const next of n.edges) {
      if (!parents.has(next)) {parents.set(next,n);queue.push(next);}
    }
    let score=random()*6 + Math.min(distance(n,p),6)*.65;
    if (hide) {
      score+=n.cover + (n.color?.length?1:0) - Math.max(0,n.z-4);
      if (nearby.some(q=>distance(n,q.brain?.goal||q)<2)) score-=9;
      const y=lowFloor(game.boxes,n.x,n.z,standing);
      if (!fits(game.boxes,n.x,y,n.z,standing)||!shapes.some(s=>fits(game.boxes,n.x,y,n.z,s))) continue;
    }
    if (score>best) {best=score;goal=n;}
  }
  const path=[];
  for (let n=goal;n;n=parents.get(n)) path.push(n);
  p.brain={goal,path,scan:0,fireAt:0,target:null};
}

function disguise(game,p) {
  const options=shapes.map((s,i)=>i).filter(i=>fits(game.boxes,p.x,p.y,p.z,shapes[i]));
  if (options.length) {
    p.shape=randomOf(options);
    p.color=p.brain.goal.color||randomOf(['#c48757','#307982','#edb671','#fff4dc','#f35b45','#8eafbb']);
  }
  p.moving=false;
}

function botWalk(game,p,dt) {
  const {path}=p.brain;
  let dest=path.at(-1);
  while (dest && distance(dest,p)<EPS) {path.pop();dest=path.at(-1);}
  if (!dest) {
    p.moving=false;
    if (!p.onGround) {
      move(p,p.role==='hunter'?game.walk:game.boxes,0,0,dt);
      return;
    }
    if (p.role==='hider') disguise(game,p);
    else setGoal(game,p,false);
    return;
  }
  const dx=dest.x-p.x,dz=dest.z-p.z;
  const f=Math.min(1,dt*(p.role==='hunter'?1.67:2.48)/Math.hypot(dx,dz));
  p.yaw=Math.atan2(-dx,-dz);p.pitch=0;
  move(p,p.role==='hunter'?game.walk:game.boxes,dx*f,dz*f,dt);
  if (!p.moving) {
    if(p.role==='hider'&&p.onGround)disguise(game,p);
    else setGoal(game,p,p.role==='hider');
  }
}

function sightLine(game,p,q) {
  const target=headCenter(q);
  const dx=target.x-p.x,dy=target.y-(p.y+EYE),dz=target.z-p.z;
  const dist=Math.hypot(dx,dy,dz);
  const o={x:p.x,y:p.y+EYE,z:p.z};
  if (dist>sceneRay(game.boxes,o,{x:dx/dist,y:dy/dist,z:dz/dist})) return;
  return {yaw:Math.atan2(-dx,-dz),pitch:Math.atan2(dy,Math.hypot(dx,dz)),dist};
}

// Compare the disguise with nearby furniture, walls and flooring. Even a
// perfect match can still be spotted at close range and never stops bullets.
export function visibility(game,q) {
  const s=size(q),near=new Map();
  const left=q.x+(s.x0??-s.w/2),right=q.x+(s.x1??s.w/2);
  const back=q.z+(s.z0??-s.d/2),front=q.z+(s.z1??s.d/2);
  for (const b of game.colors) {
    const x=Math.max(0,b.x0-right,left-b.x1);
    if (x>=.8) continue;
    const z=Math.max(0,b.z0-front,back-b.z1);
    if (z>=.8) continue;
    const y=Math.max(0,b.y0-q.y-s.h,q.y-b.y1);
    const dist=x*x+y*y+z*z;
    if (dist>=.64) continue;
    near.set(b.rgb,Math.max(near.get(b.rgb)??0,1-Math.sqrt(dist)/.8));
  }
  if (!near.size) return 1;
  // Match each final ink independently. Mixing two contrasting inks into
  // their RGB average would award camouflage for a colour nobody sees.
  let match=0;
  for (const {rgb,weight} of coverage(q.color,q.paint)) {
    let best=0;
    for (const [other,proximity] of near) {
      if (proximity<=best) continue;
      const delta=Math.hypot((rgb>>16)-(other>>16),((rgb>>8)&255)-((other>>8)&255),(rgb&255)-(other&255));
      best=Math.max(best,proximity*(1-delta/115));
    }
    match+=weight*best;
  }
  return 1-.65*Math.min(1,match);
}

// Hunters patrol without knowledge of hidden positions. A disguised player
// is less conspicuous, particularly when motionless. Always check sight lines.
function botHunt(game,p,dt,now) {
  const b=p.brain;
  if (!b.target && now>=b.scan) {
    b.scan=now+310;
    for (const q of game.players.values()) {
      if (q.role!=='hider'||!q.hp) continue;
      const line=sightLine(game,p,q);
      if (!line || line.dist>10 || (line.dist>2&&Math.cos(line.yaw-p.yaw)<.1)) continue;
      const chance=q.shape<0 ? .85 : q.moving ? .32 :
        line.dist>=6 ? 0 : .13*(1-line.dist/6)*visibility(game,q);
      if (random()<chance) {
        b.target=q.id;
        b.fireAt=now+850+random()*650;
        break;
      }
    }
  }
  if (b.target) {
    const q=game.players.get(b.target);
    const line=q?.hp&&sightLine(game,p,q);
    if (line&&line.dist<=12) {
      p.moving=false;
      p.yaw=line.yaw; p.pitch=line.pitch;
      if (now>=b.fireAt) {
        if (random()>.76) p.yaw+=.24;
        fire(game,p,now);
        b.fireAt=now+1150+random()*800;
      }
      return;
    }
    b.target=null;
  }
  botWalk(game,p,dt);
}

function spawn(group,p,at,game) {
  const near=closest(game.nodes.filter(n=>group.every(q=>distance(q,n)>=.9)&&
    (p.role==='hunter'||fits(game.boxes,n.x,lowFloor(game.boxes,n.x,n.z,standing),n.z,standing))),at);
  p.x=near.x;p.z=near.z;
  if(p.role==='hider')p.y=lowFloor(game.boxes,p.x,p.z,standing);
  group.push(p);
}
function step(game,dt,now) {
  for (const p of game.players.values()) {
    if (!p.hp || (game.phase==='hide'&&p.role==='hunter')) continue;
    if (p.bot) {
      if (p.role==='hunter') botHunt(game,p,dt,now);
      else if (p.shape<0) botWalk(game,p,dt);
      if (game.phase==='end') return;
      continue;
    }
    const i=p.input;
    if (now-i.at>650) {i.forward=0;i.right=0;i.jump=false;}
    const speed=p.role==='hunter'?3.85:p.shape===-1?2.35:1.1;
    const f=dt*speed/Math.max(1,Math.hypot(i.forward,i.right));
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    move(p,p.role==='hunter'?game.walk:game.boxes,(c*i.right-s*i.forward)*f,(-s*i.right-c*i.forward)*f,dt);
  }
}

export class Game {
  constructor(code='000000') {
    this.code=code;
    this.host='';
    this.players=new Map();
    this.map='home';
    this.role='random';
    this.phase='lobby';
    this.winner='';
    this.endReason='';
    this.round=0;
    this.shots=[];
    this.chat=[];
    this.sequence=0;
    this.deadline=0;
    this.at=0;
  }
  get humans() { return [...this.players.values()].filter(p=>!p.bot); }
  get bots() { return this.players.size-this.humans.length; }
  get chatId() { return Math.max(this.chatSerial??0,this.chat.at(-1)?.id??0); }
  join(id,name) {
    if (this.phase!=='lobby') return '本局已开始，请等房主返回大厅';
    if (this.players.has(id)) return '你已在房间中';
    if (this.humans.length>=8) return '房间已满，最多支持 8 人';
    if (typeof name!=='string') return '请先输入昵称';
    name=[...name.replace(/[<>\u0000-\u001f\u007f]/g,'').trim()].slice(0,12).join('');
    if (!name) return '请先输入昵称';
    if (this.players.size===8) this.setBots(this.bots-1);
    this.players.set(id,{...player(id,name),chatFloor:this.chatId});
    if (!this.host) this.host=id;
    else this.role='random';
    return '';
  }
  leave(id,reason='leave') {
    this.players.delete(id);
    if (this.host===id) this.host=this.humans[0]?.id||'';
    if (!this.humans.length) {
      this.players.clear();
      this.chat=[];
      this.chatSerial=0;
      this.reset();
    } else this.checkWin(reason);
  }
  setBots(n) {
    for (let i=0;i<BOT_NAMES.length;i++) {
      const id='bot'+i;
      if (i>=n) this.players.delete(id);
      else if (!this.players.has(id)) this.players.set(id,player(id,BOT_NAMES[i],true));
    }
  }
  reset() {
    this.phase='lobby';this.winner='';this.endReason='';this.deadline=0;this.shots=[];
    // Joining a room determines chat access. A new round must not restore
    // earlier messages to late joiners or reset a sender's cooldown.
    for (const [id,p] of this.players) {
      const {chatFloor,lastChat}=p;
      this.players.set(id,{...player(id,p.name,p.bot),chatFloor,lastChat});
    }
  }
  start(now) {
    this.reset();
    this.phase='hide';
    this.at=now;
    this.deadline=now+HIDE_MS;
    this.round++;
    const data=level(this.map);
    this.nodes=data.nodes;this.boxes=data.boxes;this.walk=data.walk;this.colors=data.colors;
    const players=shuffled(this.players.values());
    const count=players.length<=5?1:2;
    if (this.humans.length===1 && this.role!=='random') {
      const [human]=players.splice(players.findIndex(q=>!q.bot),1);
      if (this.role==='hunter') players.unshift(human);
      else players.push(human);
    }
    const placed=[];
    for (let i=0;i<players.length;i++) {
      const p=players[i];
      p.role=i<count?'hunter':'hider';
      if (p.role==='hunter') {
        const x=count===1?0:i===0?-1:1;
        if (fits(this.walk,x,0,6.6,hunterSize)) {p.x=x;p.z=6.6;placed.push(p);}
        else spawn(placed,p,{x,z:6.6},this);
      } else {
        const j=i-count;
        spawn(placed,p,{x:[0,-1.4,1.4,-3,3,0][j],z:j===5?3:4.75},this);
      }
    }
    for (const p of placed) if (p.bot) setGoal(this,p,p.role==='hider');
  }
  finish(winner,reason='') {
    this.phase='end';
    this.winner=winner;
    this.endReason=reason;
    for (const p of this.players.values()) p.moving=false;
  }
  checkWin(reason='') {
    if (this.phase!=='hide'&&this.phase!=='hunt') return;
    const alive=[...this.players.values()].filter(p=>p.hp>0);
    if (!alive.some(p=>p.role==='hider')) this.finish('hunter',reason);
    else if (!alive.some(p=>p.role==='hunter')) this.finish('hider',reason);
  }
  command(id,msg,now=Date.now()) {
    const p=this.players.get(id);
    if (!p||p.bot||!msg||typeof msg!=='object') return '请求无效';
    const {type}=msg;
    if (this.phase==='hide'||this.phase==='hunt') this.tick(now);
    if (type==='chat') {
      if (this.code==='000000') return '仅联机房间可以聊天';
      if (msg.round!==undefined&&msg.round!==this.round) return '回合已切换，请重新发送';
      // A 1.1 client sends no channel. A dead player can never send to
      // living players, regardless of which client or transport they use.
      const dead=p.hp===0;
      const channel=msg.channel===undefined?(dead?'dead':'all'):msg.channel;
      if (dead&&channel!=='dead') return '已淘汰，只能在淘汰频道发言';
      if (!dead&&channel!=='all'&&channel!=='team') return '无效的聊天频道';
      if (channel==='team'&&(this.phase==='lobby'||!p.role)) return '开局后才能使用阵营频道';
      const text=cleanChat(msg.text);
      if (!text) return '请输入聊天内容';
      if ([...text].length>CHAT_LIMIT) return '聊天内容不能超过 '+CHAT_LIMIT+' 个字';
      if (now-(p.lastChat??-Infinity)<CHAT_COOLDOWN) return '发言太快，请稍后再发';
      p.lastChat=now;
      const audience=this.humans.filter(q=>(q.hp===0)===dead&&(channel!=='team'||q.role===p.role)).map(q=>q.id);
      const entry={id:this.chatId+1,from:id,name:p.name,text,channel,role:p.role,round:this.round,audience};
      this.chat=[...this.chat.slice(1-CHAT_HISTORY),entry];
      return '';
    }
    if (['setup','start','skip','lobby'].includes(type)&&id!==this.host) return '仅房主可以操作';
    if (type==='setup') {
      if (this.phase!=='lobby') return '请先返回大厅';
      const {map=this.map,bots=this.bots,role=this.role}=msg;
      if (!MAPS.includes(map)) return '请选择有效场景';
      if (!Number.isInteger(bots)||bots<0||bots+this.humans.length>8) return '房间最多支持 8 人';
      if (!['hunter','hider','random'].includes(role)||(role!=='random'&&this.humans.length>1)) return '多人联机时随机分配身份';
      this.setBots(bots);this.map=map;this.role=role;
      return '';
    }
    if (type==='lobby') {
      if (this.phase!=='end') return '请等待本局结束';
      this.reset();
      return '';
    }
    if (type==='start') {
      if (!['lobby','end'].includes(this.phase)) return '对局进行中';
      if (this.players.size<2) return '至少需要 2 人，邀请好友或添加电脑玩家';
      this.start(now);
      return '';
    }
    if (type==='skip') {
      if (this.code!=='000000'||this.phase!=='hide'||this.humans.length!==1) return '仅单人练习可以跳过躲藏时间';
      // Finish computer players' walks instead of revealing their spawn points.
      for (const q of this.players.values()) if (q.bot&&q.role==='hider'&&q.shape<0) {
        q.x=q.brain.goal.x; q.z=q.brain.goal.z; q.y=lowFloor(this.boxes,q.x,q.z,standing); q.brain.path=[];
        disguise(this,q);
      }
      this.phase='hunt';this.deadline=now+HUNT_MS;
      return '';
    }
    if (type==='place') {
      if(this.phase!=='hide'&&this.phase!=='hunt')return '对局已结束，不能再摆放';
      if(!p.hp||p.role!=='hider')return '只有存活的火柴人可以摆放';
      if(msg.round!==undefined&&msg.round!==this.round)return '回合已切换，请重新摆放';
      if(msg.yaw!==undefined&&(!Number.isFinite(msg.yaw)||Math.abs(msg.yaw)>1e7))return '无效的摆放朝向';
      const point=placement(this.map,p,msg.eye,msg.dir,msg.yaw);
      if(!point)return '这里放不下，试试其他位置';
      delete p.tight;
      // Interpolate motion on a surface, never a fresh drop onto it.
      Object.assign(p,point,{vy:0,onGround:true,moving:false,input:clearInput(),placementId:(p.placementId??0)+1});
      return '';
    }
    if ((this.phase!=='hide'&&this.phase!=='hunt')||!p.hp) return '';
    if (type==='skin') {
      if (p.role!=='hider') return '只有火柴人可以变身';
      const {shape=p.shape,color=p.color,paint}=msg;
      if (paint!==undefined&&msg.round!==undefined&&msg.round!==this.round) return '回合已切换，请重新绘制';
      if (!Number.isInteger(shape)||shape< -1||shape>=shapes.length||!validColor(color)) return '请选择有效的姿势和颜色';
      if (paint!==undefined&&!validPaint(paint)) return '涂装无效，请重新绘制';
      const point=changePose(this.boxes,p,shapes[shape]||standing);
      if (!point) return '空间不足，移动一点再换姿势';
      const changed=shape!==p.shape;
      Object.assign(p,point,{shape,color});
      // A shorter folded limb may no longer be touching the edge below it.
      if(changed&&p.placementId&&!p.pin&&p.onGround&&p.y>EPS&&
         fits(this.boxes,p.x,p.y,p.z,poseBounds(shapes[shape]||standing,bodyYaw(p)),{x:0,y:-.0001,z:0})){
        p.tight=true;
        p.onGround=false;
      }
      if (paint==='') delete p.paint;
      else if (paint!==undefined) p.paint=paint;
      return '';
    }
    if (type==='input'||type==='shoot') {
      if (p.role==='hunter'&&this.phase!=='hunt') return '';
      const {yaw=p.yaw,pitch=p.pitch,forward=0,right=0}=msg;
      if (![yaw,pitch,forward,right].every(Number.isFinite)) return '操作无效';
      if(p.role==='hider')p.bodyYaw??=p.yaw;
      p.yaw=yaw%(Math.PI*2);p.pitch=clamp(pitch,-Math.PI/2,Math.PI/2);
      if (type==='input') {
        p.input={at:now,forward:clamp(forward,-1,1),right:clamp(right,-1,1),jump:p.input.jump||msg.jump===true};
      } else if (p.role==='hunter') fire(this,p,now);
      return '';
    }
    return '未知操作';
  }
  tick(now=Date.now()) {
    if (this.phase!=='hide'&&this.phase!=='hunt') return;
    if (now<=this.at) return;
    // Count wall time even if a browser tab sleeps. Bound the physics catch-up
    // so a stalled client cannot make a stale movement input cross the map.
    this.at=Math.max(this.at,now-250);
    if (this.phase==='hide'&&this.at>=this.deadline) {
      this.phase='hunt';
      this.deadline+=HUNT_MS;
    }
    if (this.at>=this.deadline) {this.finish('hider');return;}
    while (this.at<now) {
      const end=Math.min(now,this.deadline);
      const next=end-this.at<=1000/60+.001 ? end : this.at+1000/60;
      if (next>this.at) step(this,(next-this.at)/1000,next);
      this.at=next;
      if (this.phase==='end') break;
      if (next>=this.deadline) {
        if (this.phase==='hunt') {this.finish('hider');break;}
        this.phase='hunt';
        this.deadline+=HUNT_MS;
      }
    }
    this.shots=this.shots.filter(s=>now-s.at<450);
  }
  snapshot(id,now=Date.now(),chatAfter,chatVersion=CHAT_VERSION) {
    const me=this.players.get(id);
    const blind=this.phase==='hide'&&me?.role==='hunter';
    const players=[...this.players.values()].map(p=>{
      const {brain,input,lastShot,chatFloor,lastChat,...state}=p;
      if (blind&&p.role==='hider') return {...playerView(p),role:p.role};
      return state;
    });
    const shots=this.shots.filter(s=>now-s.at<450).map(({at,...shot})=>shot);
    const active=this.phase==='hide'||this.phase==='hunt';
    const state={type:'state',code:this.code,id,host:this.host,map:this.map,bots:this.bots,
      role:this.role,phase:this.phase,remaining:active?Math.max(0,this.deadline-now):0,
      winner:this.winner,endReason:this.endReason,round:this.round,players,shots};
    if (me&&!me.bot&&this.code!=='000000') {
      state.chatVersion=CHAT_VERSION;
      const after=Math.max(me.chatFloor??0,chatAfter??0);
      if (chatAfter===undefined||this.chatId>after) {
        const entries=visibleChat(this,me,after,chatVersion);
        if (chatAfter===undefined||entries.length) state.chat=entries;
      }
    }
    return state;
  }
}

function playerView(p) {
  const {input,lastShot,...hidden}=player(p.id,p.name,p.bot);
  return hidden;
}

// Private server checkpoints. Only snapshot() should ever be sent to a player.
// The level's deterministic node order lets us omit the entire cyclic graph.
export function packGame(game) {
  const {nodes,boxes,walk,colors,players,shots,...state}=game;
  // An older server can discard channel history while rewriting a room.
  // Preserve the high-water mark so new messages still advance client cursors.
  state.chatSerial=game.chatId;
  if (nodes) {
    // A lobby can select a different map before start() replaces its old graph.
    for (const [map,data] of levels) if (data.nodes===nodes) state.levelMap=map;
  }
  state.players=Array.from(players.values(),p=>{
    const {brain,input,lastShot,...record}=p;
    record.input={...input,at:Number.isFinite(input.at)?input.at:null};
    record.lastShot=Number.isFinite(lastShot)?lastShot:null;
    if (brain) record.brain={
      ...brain,goal:nodes.indexOf(brain.goal),path:brain.path.map(n=>nodes.indexOf(n))
    };
    return record;
  });
  state.shots=shots.map(s=>({...s}));
  return state;
}

export function unpackGame(checkpoint) {
  const {levelMap,players,shots,...state}=checkpoint;
  const game=Object.assign(new Game(state.code),state);
  if (levelMap) Object.assign(game,level(levelMap));
  for (const record of players) {
    const {brain,input,lastShot,...p}=record;
    if(p.pin&&p.bodyYaw===undefined&&game.boxes){
      const restored=restoreSupport(game.boxes,p)
      if(restored)Object.assign(p,restored)
      else {delete p.pin;p.onGround=false}
    }
    p.input={...input,at:input.at??-Infinity};
    p.lastShot=lastShot??-Infinity;
    if (brain) p.brain={
      ...brain,goal:game.nodes[brain.goal],path:brain.path.map(i=>game.nodes[i])
    };
    game.players.set(p.id,p);
  }
  game.shots=shots.map(s=>({...s}));
  return game;
}

// Predict one movement step on a local snapshot copy. Call only when controls
// are unlocked. The server still handles all hit, disguise and phase changes.
export function predictPlayer(p,map,input,dt) {
  if (!p.hp || p.bot || dt<=0) return p;
  const prediction={...p,yaw:(input.yaw??p.yaw)%(2*Math.PI),input:{
    at:0,forward:clamp(input.forward??0,-1,1),right:clamp(input.right??0,-1,1),
    jump:input.jump===true
  }};
  if(p.role==='hider')prediction.bodyYaw??=p.yaw;
  step({players:[prediction],boxes:level(map).boxes,walk:level(map).walk,phase:'hunt'},dt,0);
  const {input:ignored,...next}=prediction;
  if (!next.tight)delete p.tight;
  if (!next.pin){delete p.pin;delete p.normal;}
  return Object.assign(p,next);
}
