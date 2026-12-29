import { world, shapes } from './world.mjs';

export const HIDE_MS = 120000, HUNT_MS = 180000, SHOT_MS = 360;
export const CHAT_LIMIT = 80, CHAT_COOLDOWN = 800, CHAT_HISTORY = 30;

// Messages are single-line plain text. Keep emoji joiners and count Unicode
// code points, not UTF-16 code units. Reject invisible-only submissions.
export function cleanChat(value) {
  if (typeof value!=='string') return '';
  const text=value.replace(/[\s\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ud800-\udfff]+/gu,' ').trim();
  return /[^\s\u200c\u200d\ufe0f]/u.test(text)?text:'';
}

const MAPS = ['home','garage','gallery','studio'];
const BOT_NAMES = ['橘子','小麦','薄荷','可乐','阿布','小熊','山竹'];
const STICK = {w:0.62,h:1.68,d:0.62};
const X = 10, Z = 8, Y = 5, EYE = 1.48, EPS = 1e-6, GRAVITY = 17;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const size = p => shapes[p.shape] || STICK;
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
    color:'#ffb638',moving:false,vy:0,onGround:true,input:clearInput(),lastShot:-Infinity };
}

// All positions in the simulation are feet positions. Level solids are centered.
function obstacle({x,y,z,w,h,d,color}) {
  return {x0:x-w/2,x1:x+w/2,y0:y-h/2,y1:y+h/2,z0:z-d/2,z1:z+d/2,color};
}
function fits(boxes,x,y,z,s) {
  const l=x-s.w/2,r=x+s.w/2,n=z-s.d/2,f=z+s.d/2;
  if (l < -X-EPS || r > X+EPS || n < -Z-EPS || f > Z+EPS || y < -EPS || y+s.h > Y+EPS) return false;
  for (const b of boxes) {
    if (l < b.x1-EPS && r > b.x0+EPS && n < b.z1-EPS && f > b.z0+EPS
        && y < b.y1-EPS && y+s.h > b.y0+EPS) return false;
  }
  return true;
}

// Sweep each axis separately, so even a thin shelf can stop a fast fall and
// diagonal movement slides along furniture. A transformation uses the same bounds.
function move(p,boxes,dx,dz,dt) {
  const s=size(p), rx=s.w/2, rz=s.d/2;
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
  if (p.onGround) { y=floor; p.vy=0; }
  if (y+s.h>ceiling) { y=ceiling-s.h; p.vy=0; }
  p.y=y;
}

function boxRay(o,d,b) {
  let near=0,far=Infinity;
  for (const axis of ['x','y','z']) {
    const lo=b[axis+'0'], hi=b[axis+'1'];
    if (Math.abs(d[axis])<1e-9) {
      if (o[axis]<lo || o[axis]>hi) return Infinity;
    } else {
      const a=(lo-o[axis])/d[axis], c=(hi-o[axis])/d[axis];
      near=Math.max(near,Math.min(a,c));
      far=Math.min(far,Math.max(a,c));
      if (near>far) return Infinity;
    }
  }
  return near;
}

function sceneRay(boxes,o,d) {
  let t=Infinity;
  for (const [k,lo,hi] of [['x',-X,X],['y',0,Y],['z',-Z,Z]]) {
    if (Math.abs(d[k])>1e-9) t=Math.min(t,((d[k]>0?hi:lo)-o[k])/d[k]);
  }
  for (const b of boxes) t=Math.min(t,boxRay(o,d,b));
  return t;
}

// Narrow phase in normalized shape space. March from the box entry point to
// avoid hitting the empty corners of a sphere/cone or the hole of a ring.
function playerRay(p,o,d) {
  const {w,h,d:depth}=size(p),cy=p.y+h/2;
  let t=boxRay(o,d,obstacle({x:p.x,y:cy,z:p.z,w,h,d:depth}));
  if (!Number.isFinite(t) || p.shape<=0) return t;
  const step=Math.min(w,h,depth)/2;
  for (let i=0;i<80;i++) {
    const x=(o.x+d.x*t-p.x)*2/w,y=(o.y+d.y*t-cy)*2/h,z=(o.z+d.z*t-p.z)*2/depth;
    if (Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>1.001) break;
    const r=Math.hypot(x,z);
    let dist;
    switch (p.shape) {
      case 1: dist=Math.hypot(x,y,z)-1; break;
      case 2: dist=r-1; break;
      case 3: dist=(r-(1-y)/2)*.89; break;
      case 4: dist=(Math.max(Math.abs(x),Math.abs(z))-(1-y)/2)*.89; break;
      case 5: dist=Math.hypot(r,Math.max(0,Math.abs(y)*h/w-(h/w-1)))-1; break;
      case 6: dist=Math.hypot(Math.hypot(x,y)-1+depth/w,z*depth/w)-depth/w; break;
      case 7: dist=Math.abs(x)+Math.abs(z)*.5-1; break;
      default: return t;
    }
    if (dist<.002) return t;
    t+=dist*step;
  }
  return Infinity;
}

function shotRay(p) {
  return { x:-Math.sin(p.yaw)*Math.cos(p.pitch), y:Math.sin(p.pitch), z:-Math.cos(p.yaw)*Math.cos(p.pitch) };
}

function fire(game,p,now) {
  if (now-p.lastShot<SHOT_MS) return;
  p.lastShot=now;
  const o={x:p.x,y:p.y+EYE,z:p.z},d=shotRay(p);
  let t=sceneRay(game.boxes,o,d),victim;
  for (const q of game.players.values()) {
    if (q.role!=='hider'||!q.hp) continue;
    const hit=playerRay(q,o,d);
    if (hit<t-EPS) {t=hit; victim=q;}
  }
  game.shots.push({seq:++game.sequence,id:p.id,...o,tx:o.x+d.x*t,ty:o.y+d.y*t,tz:o.z+d.z*t,hit:victim?.id||'',at:now});
  if (victim) {
    victim.hp--;
    if (!victim.hp) {victim.moving=false;victim.vy=0;}
    else if (victim.bot) {
      victim.shape=-1;
      setGoal(game,victim,true);
    }
    game.checkWin();
  }
}

// Static level navigation graph. Adjacent half-metre grid points are closer
// than the width of a player so the full edge is guaranteed to be clear.
const levels=new Map();
function level(map) {
  if (levels.has(map)) return levels.get(map);
  const {solids,objects}=world(map);
  const boxes=solids.map(obstacle);
  const colors=[...boxes,...objects.filter(o=>o.shell).map(obstacle)]
    .filter(b=>validColor(b.color))
    .map(b=>({...b,rgb:parseInt(b.color.slice(1),16)}));
  const grid=new Map();
  for (let i=-19;i<=19;i++) for (let j=-15;j<=15;j++) {
    const x=i/2,z=j/2;
    if (!fits(boxes,x,0,z,STICK)) continue;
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
  const data={boxes,colors,nodes:[...grid.values()]};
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
      if (!shapes.some(s=>fits(game.boxes,n.x,0,n.z,s))) continue;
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
    if (p.role==='hider') disguise(game,p);
    else setGoal(game,p,false);
    return;
  }
  const dx=dest.x-p.x,dz=dest.z-p.z;
  const f=Math.min(1,dt*(p.role==='hunter'?1.67:2.48)/Math.hypot(dx,dz));
  p.yaw=Math.atan2(-dx,-dz);p.pitch=0;
  move(p,game.boxes,dx*f,dz*f,dt);
  if (!p.moving) setGoal(game,p,p.role==='hider');
}

function sightLine(game,p,q) {
  const s=size(q);
  const dx=q.x-p.x+(q.shape===6?s.w*.37:0),dy=q.y+s.h*.5-(p.y+EYE),dz=q.z-p.z;
  const dist=Math.hypot(dx,dy,dz);
  const o={x:p.x,y:p.y+EYE,z:p.z};
  if (dist>sceneRay(game.boxes,o,{x:dx/dist,y:dy/dist,z:dz/dist})) return;
  return {yaw:Math.atan2(-dx,-dz),pitch:Math.atan2(dy,Math.hypot(dx,dz)),dist};
}

// Compare the disguise with nearby furniture, walls and flooring. Even a
// perfect match can still be spotted at close range and never stops bullets.
function visibility(game,q) {
  const s=size(q),rgb=parseInt(q.color.slice(1),16);
  let match=0;
  for (const b of game.colors) {
    const x=Math.max(0,b.x0-q.x-s.w/2,q.x-s.w/2-b.x1);
    const y=Math.max(0,b.y0-q.y-s.h,q.y-b.y1);
    const z=Math.max(0,b.z0-q.z-s.d/2,q.z-s.d/2-b.z1);
    const dist=x*x+y*y+z*z;
    if (dist>.64) continue;
    const delta=Math.hypot((rgb>>16)-(b.rgb>>16),((rgb>>8)&255)-((b.rgb>>8)&255),(rgb&255)-(b.rgb&255));
    match=Math.max(match,(1-Math.sqrt(dist)/.8)*(1-delta/115));
  }
  return 1-.65*match;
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
      const chance=q.shape<0 ? .85 : q.moving ? .32 : .13*Math.max(0,1-line.dist/6)*visibility(game,q);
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

function spawn(group,p,at,nodes) {
  const near=closest(nodes.filter(n=>group.every(q=>distance(q,n)>=.9)),at);
  p.x=near.x;p.z=near.z;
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
    const speed=p.role==='hunter'?3.85:p.shape===-1?3.5:2.65;
    const f=dt*speed/Math.max(1,Math.hypot(i.forward,i.right));
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    move(p,game.boxes,(c*i.right-s*i.forward)*f,(-s*i.right-c*i.forward)*f,dt);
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
  get chatId() { return this.chat.at(-1)?.id??0; }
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
    this.nodes=data.nodes; this.boxes=data.boxes;this.colors=data.colors;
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
        if (fits(this.boxes,x,0,6.6,STICK)) {p.x=x;p.z=6.6;placed.push(p);}
        else spawn(placed,p,{x,z:6.6},this.nodes);
      } else {
        const j=i-count;
        spawn(placed,p,{x:[0,-1.4,1.4,-3,3,0][j],z:j===5?3:4.75},this.nodes);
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
      const text=cleanChat(msg.text);
      if (!text) return '请输入聊天内容';
      if ([...text].length>CHAT_LIMIT) return '聊天内容不能超过 '+CHAT_LIMIT+' 个字';
      if (now-(p.lastChat??-Infinity)<CHAT_COOLDOWN) return '发言太快，请稍后再发';
      p.lastChat=now;
      const entry={id:this.chatId+1,from:id,name:p.name,text};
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
        q.x=q.brain.goal.x; q.z=q.brain.goal.z; q.brain.path=[];
        disguise(this,q);
      }
      this.phase='hunt';this.deadline=now+HUNT_MS;
      return '';
    }
    if ((this.phase!=='hide'&&this.phase!=='hunt')||!p.hp) return '';
    if (type==='skin') {
      if (p.role!=='hider') return '只有火柴人可以变身';
      const {shape=p.shape,color=p.color}=msg;
      if (!Number.isInteger(shape)||shape< -1||shape>=shapes.length||!validColor(color)) return '请选择有效的形状和颜色';
      const s=shapes[shape]||STICK;
      const x=clamp(p.x,-X+s.w/2,X-s.w/2), z=clamp(p.z,-Z+s.d/2,Z-s.d/2);
      if (!fits(this.boxes,x,p.y,z,s)) return '空间不足，移动一点再变身';
      Object.assign(p,{x,z,shape,color});
      return '';
    }
    if (type==='input'||type==='shoot') {
      if (p.role==='hunter'&&this.phase!=='hunt') return '';
      const {yaw=p.yaw,pitch=p.pitch,forward=0,right=0}=msg;
      if (![yaw,pitch,forward,right].every(Number.isFinite)) return '操作无效';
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
  snapshot(id,now=Date.now(),chatAfter) {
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
      const after=Math.max(me.chatFloor??0,chatAfter??0);
      if (chatAfter===undefined||this.chatId>after) state.chat=this.chat.filter(m=>m.id>after);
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
  const {nodes,boxes,colors,players,shots,...state}=game;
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
  step({players:[prediction],boxes:level(map).boxes,phase:'hunt'},dt,0);
  const {input:ignored,...next}=prediction;
  return Object.assign(p,next);
}
