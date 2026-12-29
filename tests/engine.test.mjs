import {aim} from './aim.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, HIDE_MS, HUNT_MS, SHOT_MS } from '../public/engine.mjs';
import { maps, shapes, standing, world } from '../public/world.mjs';

function match(n=2,map='home') {
  const g=new Game();
  for (let i=1;i<=n;i++) assert.equal(g.join('p'+i,'玩家'+i),'');
  assert.equal(g.command(g.host,{type:'setup',map},0),'');
  assert.equal(g.command(g.host,{type:'start'},0),'');
  return g;
}
function roles(g) {
  const all=[...g.players.values()];
  return [all.find(p=>p.role==='hunter'),all.find(p=>p.role==='hider')];
}
function canStand(p,map) {
  const {w,h,d}=p.role==='hunter'?{w:.62,h:1.68,d:.62}:shapes[p.shape]||standing;
  assert.ok(Math.abs(p.x)+w/2<=10.000001 && Math.abs(p.z)+d/2<=8.000001);
  assert.ok(p.y>=-1e-6 && p.y+h<=5.000001);
  for (const b of world(map).solids) {
    assert.ok(Math.abs(p.x-b.x)>=(w+b.w)/2-1e-6
      ||Math.abs(p.z-b.z)>=(d+b.d)/2-1e-6
      ||Math.abs(p.y+h/2-b.y)>=(h+b.h)/2-1e-6,
      map+' '+p.id+' inside '+JSON.stringify(b));
  }
}

test('2–8 players, exact team sizes, host permissions, roster limits and starting positions',()=>{
  const g=new Game();
  assert.equal(g.join('p1','主持人'),'');
  assert.ok(g.command('p1',{type:'start'},0));
  for (let n=2;n<=8;n++) {
    const game=match(n);
    const state=game.snapshot(game.host,0);
    assert.equal(state.players.filter(p=>p.role==='hunter').length,n<=5?1:2);
    assert.equal(state.players.filter(p=>p.role==='hider').length,n-(n<=5?1:2));
    assert.equal(state.remaining,120000);
    assert.equal(state.players.length,n);
    for (const p of state.players) canStand(p,state.map);
    assert.ok(game.join('late','迟到'));
    assert.ok(game.command('p1',{type:'skip'},100));
    assert.ok(game.command('p2',{type:'lobby'},100));
    assert.equal(g.join('p'+n,'玩家'+n),'');
  }
  assert.ok(g.join('p9','第九人'));
  assert.ok(g.command('p2',{type:'start'},0));
  assert.ok(g.command('p1',{type:'setup',role:'hunter'},0));
  assert.ok(g.command('p1',{type:'setup',bots:1},0));
  assert.equal(g.phase,'lobby');
  g.leave('p1');
  assert.equal(g.host,'p2');
});

test('hunter cannot see hiding places, jump, shoot or move until exactly 120 seconds',()=>{
  const g=match(),[hunter,hider]=roles(g);
  const {x,y,z}=hunter;
  g.command(hider.id,{type:'skin',color:'#facade',shape:5},0);
  const hidden=g.snapshot(hunter.id,0).players.find(q=>q.id===hider.id);
  assert.equal(hidden.shape,-1);
  assert.equal(hidden.x,0);assert.equal(hidden.z,0);
  assert.notEqual(hidden.color,hider.color);
  assert.equal(g.snapshot(hider.id,0).players.find(q=>q.id===hider.id).shape,5);
  g.command(hunter.id,{type:'input',forward:1,jump:true},119800);
  g.command(hunter.id,{type:'shoot'},119999);
  assert.equal(g.shots.length,0);
  assert.equal(g.phase,'hide');
  assert.deepEqual([hunter.x,hunter.y,hunter.z],[x,y,z]);
  g.command(hunter.id,{type:'input',forward:1,jump:true},120000);
  assert.equal(g.phase,'hunt');
  assert.equal(g.snapshot(hunter.id,120000).remaining,HUNT_MS);
  g.tick(120100);
  assert.ok(hunter.y>0&&hunter.z<z);
  g.tick(HIDE_MS+HUNT_MS);
  assert.equal(g.winner,'hider');
  assert.equal(g.command(g.host,{type:'lobby'},HIDE_MS+HUNT_MS),'');
  assert.equal(g.phase,'lobby');
});

test('two hits are required, shots stop at cover, host can start a fresh round',()=>{
  const g=match(),[hunter,hider]=roles(g);
  Object.assign(hunter,{x:0,z:5});
  Object.assign(hider,{x:0,z:1});
  g.boxes=[{x0:-1,x1:1,y0:0,y1:2,z0:2,z1:2.1}];
  const shoot=n=>g.command(hunter.id,aim(hunter,hider),HIDE_MS+n);
  shoot(0);
  assert.equal(g.shots[0].tz,2.1);
  assert.equal(hider.hp,2);
  g.boxes=[];
  shoot(SHOT_MS);
  assert.equal(hider.hp,1);
  shoot(SHOT_MS+1);
  assert.equal(hider.hp,1);
  assert.equal(g.phase,'hunt');
  shoot(SHOT_MS*2);
  assert.equal(hider.hp,0);
  assert.equal(g.winner,'hunter');
  assert.equal(g.phase,'end');
  assert.equal(g.command(g.host,{type:'start'},HIDE_MS+3000),'');
  assert.equal(g.round,2);
  assert.ok([...g.players.values()].every(p=>p.hp===2));
  assert.equal(g.shots.length,0);
});

test('all eight folded poses take head and torso hits, not empty space above',()=>{
  assert.equal(shapes.length,8);
  for (const [shape,s] of shapes.entries()) {
    const g=match(),[hunter,hider]=roles(g);
    g.boxes=[];
    Object.assign(hunter,{x:0,z:5});
    Object.assign(hider,{x:0,z:1});
    assert.equal(g.command(hider.id,{type:'skin',shape,color:'#9abcdef'.slice(0,7)},0),'');
    hider.yaw=shape*.72;
    g.command(hunter.id,{type:'shoot',yaw:0,pitch:0},HIDE_MS);
    assert.equal(hider.hp,2,'a shot at adult height misses');
    g.command(hunter.id,aim(hunter,hider),HIDE_MS+SHOT_MS);
    assert.equal(hider.hp,1,s.name);
    g.command(hunter.id,aim(hunter,hider,2),HIDE_MS+2*SHOT_MS);
    assert.equal(hider.hp,0,s.name);
  }
});

test('skin validation, low shelves, walls, jump and landing never allow embedding',()=>{
  const g=match(),[,p]=roles(g);
  const send=(msg,t=0)=>g.command(p.id,msg,t);
  Object.assign(p,{x:0,y:0,z:.5});
  g.boxes=[{x0:-1,x1:1,y0:0,y1:.65,z0:-1,z1:0}];
  assert.ok(send({type:'skin',shape:8}));
  assert.ok(send({type:'skin',color:'red'}));
  assert.ok(send({type:'input',forward:NaN}));
  send({type:'input',forward:1});
  g.tick(250);
  assert.ok(Math.abs(p.z-standing.d/2)<1e-6);
  assert.ok(send({type:'skin',shape:1},250));
  send({type:'input',forward:1,jump:true},250);
  g.tick(500);g.tick(625);
  assert.ok(p.y>1.14&&p.y<=1.151&&p.z<0);
  send({type:'input'},625);
  g.tick(875);
  assert.ok(Math.abs(p.y-.65)<1e-6);
  assert.equal(p.onGround,true);
  assert.equal(send({type:'skin',shape:0},875),'');
  g.boxes=[{x0:-1,x1:1,y0:.1,y1:1.2,z0:-1,z1:1}];
  Object.assign(p,{x:0,z:0,y:0});
  assert.ok(send({type:'skin',shape:-1},875));
  assert.equal(p.shape,0);
  send({type:'input',jump:true},875);
  g.tick(950);
  assert.ok(p.y+shapes[p.shape].h<=.100001);
  p.x=9.97;
  assert.equal(send({type:'skin',shape:1},950),'');
  assert.ok(p.x+shapes[p.shape].w/2<=10);
});

test('solo practice, every map and all bot placements respect level solids',()=>{
  for (const map of Object.keys(maps)) {
    for (const role of ['hunter','hider']) {
      const g=new Game();
      g.join('me','玩家');
      assert.equal(g.command('me',{type:'setup',map,role,bots:7},0),'');
      g.command('me',{type:'start'},0);
      assert.equal(g.players.get('me').role,role);
      for (const p of g.players.values()) canStand(p,map);
      for (let i=1;i<=30;i++) g.tick(i*50);
      assert.equal(g.command('me',{type:'skip'},1600),'');
      assert.equal(g.phase,'hunt');
      for (const p of g.players.values()) {
        canStand(p,map);
        if (p.bot&&p.role==='hider') assert.ok(p.shape>=0);
      }
      g.leave('me');
      assert.equal(g.players.size,0);
    }
  }
});

test('a lost team concedes, bot seats yield to friends, invalid configuration is atomic',()=>{
  const g=new Game();
  g.join('a','测试');
  assert.ok(g.command('a',{type:'setup',map:'bad',bots:5}));
  assert.equal(g.players.size,1);
  g.command('a',{type:'setup',bots:7,role:'hunter'});
  assert.equal(g.join('b','朋友'),'');
  assert.equal(g.players.size,8);
  assert.equal(g.bots,6);
  assert.equal(g.role,'random');
  const paired=match();
  paired.leave(roles(paired)[0].id);
  assert.equal(paired.phase,'end');
  assert.equal(paired.winner,'hider');
});

test('network rooms retain the full hiding phase with a single human and computer players',()=>{
  const g=new Game('638145');
  g.join('p','房主');
  g.command('p',{type:'setup',bots:4},0);
  g.command('p',{type:'start'},0);
  assert.ok(g.command('p',{type:'skip'},50));
  assert.equal(g.phase,'hide');
  g.tick(119999);
  assert.equal(g.phase,'hide');
  g.tick(120000);
  assert.equal(g.phase,'hunt');
});

test('two different hunters can share an elimination, and changing form never restores health',()=>{
  const g=match(6);
  const roster=[...g.players.values()];
  const [a,b]=roster.filter(p=>p.role==='hunter');
  const [target,...others]=roster.filter(p=>p.role==='hider');
  g.boxes=[];
  for(const p of others)Object.assign(p,{x:5,z:0});
  Object.assign(a,{x:0,z:5});
  Object.assign(b,{x:0,z:6});
  Object.assign(target,{x:0,z:1});
  g.command(a.id,aim(a,target),HIDE_MS);
  assert.equal(target.hp,1);
  g.command(target.id,{type:'skin',shape:1,color:'#2468ac'},HIDE_MS+1);
  assert.equal(target.hp,1);
  g.command(b.id,aim(b,target),HIDE_MS+2);
  assert.equal(target.hp,0);
  assert.equal(g.phase,'hunt');
  assert.ok(others.every(p=>p.hp===2));
});
