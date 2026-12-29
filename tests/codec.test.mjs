import {aim} from './aim.mjs'
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game, HIDE_MS, HUNT_MS, SHOT_MS, packGame, unpackGame, predictPlayer} from '../public/engine.mjs';
import {maps} from '../public/world.mjs';

function restore(game,now) {
  const json=JSON.stringify(packGame(game));
  assert.ok(json.length<10000,'checkpoints omit static geometry and navigation');
  const next=unpackGame(JSON.parse(json));
  assert.ok(next instanceof Game);
  assert.ok(next.players instanceof Map);
  for (const p of game.humans) {
    assert.equal(JSON.stringify(next.snapshot(p.id,now)),JSON.stringify(game.snapshot(p.id,now)));
  }
  assert.equal(JSON.stringify(packGame(next)),json);
  return next;
}

test('server checkpoint restores room membership, timers and independent input records',()=>{
  const game=new Game('900763');
  game.join('a','房主');
  game.join('b','玩家');
  const next=restore(game,0);
  assert.equal(next.players.get('b').lastShot,-Infinity);
  assert.equal(next.players.get('b').input.at,-Infinity);
  next.leave('a');
  assert.equal(next.host,'b');
  assert.equal(game.host,'a');
  game.command('a',{type:'start'},0);
  const hider=game.humans.find(p=>p.role==='hider');
  game.command(hider.id,{type:'input',forward:.75,jump:true,yaw:.3},0);
  const saved=packGame(game);
  const fork=unpackGame(saved);
  fork.tick(50);
  assert.ok(fork.players.get(hider.id).y>0);
  assert.equal(hider.input.jump,true);
  assert.equal(saved.players.find(p=>p.id===hider.id).input.jump,true);
  game.tick(50);
  assert.deepEqual(game.snapshot(hider.id,50),fork.snapshot(hider.id,50));
  const ended=restore(fork,50);
  ended.tick(HIDE_MS+HUNT_MS);
  assert.equal(restore(ended,HIDE_MS+HUNT_MS).winner,'hider');
});

test('restoring across bot motion keeps graph references and hunting AI on all maps',async()=>{
  const other=await import('../public/engine.mjs?isolated');
  const now=1750000000000;
  for (const map of Object.keys(maps)) {
    let game=new Game('107834');
    game.join('a','房主');
    game.command('a',{type:'setup',map,bots:7,role:'hunter'},now);
    game.command('a',{type:'start'},now);
    // Decode once through another module instance with an independent graph cache.
    const copy=other.unpackGame(JSON.parse(JSON.stringify(packGame(game))));
    assert.notEqual(copy.nodes,game.nodes);
    assert.equal(JSON.stringify(other.packGame(copy)),JSON.stringify(packGame(game)));
    const initial=game.nodes;
    for (const elapsed of [0,50,220,440,760,990,HIDE_MS,HIDE_MS+200,HIDE_MS+400]) {
      game.tick(now+elapsed);
      game=restore(game,now+elapsed);
      assert.equal(game.nodes,initial);
      for (const p of game.players.values()) if (p.bot) {
        assert.ok(game.nodes.includes(p.brain.goal));
        assert.ok(p.brain.path.every(n=>game.nodes.includes(n)));
      }
    }
    assert.equal(game.phase,'hunt');
    assert.ok([...game.players.values()].some(p=>p.bot&&p.moving));
    game.finish('hider');
    game.command('a',{type:'lobby'},now+HIDE_MS+500);
    game.command('a',{type:'setup',map:'home'},now+HIDE_MS+500);
    game=restore(game,now+HIDE_MS+500);
    game.command('a',{type:'start'},now+HIDE_MS+500);
    assert.equal(game.round,2);
    assert.equal(game.map,'home');
  }
});

test('restored volleys respect cover, cooldown, hit count, victory and rematch',()=>{
  let game=new Game('820324');
  game.join('a','A');
  game.join('b','B');
  game.command('a',{type:'start'},0);
  game=restore(game,0);
  const hunter=game.humans.find(p=>p.role==='hunter').id;
  const hider=game.humans.find(p=>p.role==='hider').id;
  const fire=elapsed=>game.command(hunter,aim(game.players.get(hunter),game.players.get(hider)),HIDE_MS+elapsed);
  fire(-1);
  game=restore(game,HIDE_MS-1);
  assert.equal(game.sequence,0);
  fire(0);
  game=restore(game,HIDE_MS);
  assert.equal(game.players.get(hider).hp,1);
  assert.equal(game.shots[0].hit,hider);
  fire(SHOT_MS-1);
  game=restore(game,HIDE_MS+SHOT_MS-1);
  assert.equal(game.sequence,1);
  fire(SHOT_MS);
  game=restore(game,HIDE_MS+SHOT_MS);
  assert.equal(game.sequence,2);
  assert.equal(game.phase,'end');
  assert.equal(game.winner,'hunter');
  assert.equal(game.players.get(hider).hp,0);
  game.command('a',{type:'start'},HIDE_MS+SHOT_MS+1);
  assert.equal(game.round,2);
  assert.equal(game.shots.length,0);
});

test('local prediction matches server physics for running, jumping and colliding',()=>{
  const game=new Game('536219');
  game.join('a','A');
  game.join('b','B');
  game.command('a',{type:'start'},0);
  const id=game.humans.find(p=>p.role==='hider').id;
  const p=game.snapshot(id,0).players.find(p=>p.id===id);
  for (let i=0;i<110;i++) {
    const input={type:'input',forward:-1,right:i<50 ? .25 : 0,yaw:0,jump:i===5};
    game.command(p.id,input,i*16);
    game.tick((i+1)*16);
    assert.equal(predictPlayer(p,game.map,input,.016),p);
    assert.deepEqual(p,game.snapshot(p.id,(i+1)*16).players.find(q=>q.id===p.id));
  }
  assert.equal(p.onGround,true);
});
