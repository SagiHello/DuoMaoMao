import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game,packGame,unpackGame,CHAT_COOLDOWN,HIDE_MS} from '../public/engine.mjs';

const say=text=>({type:'chat',text});

test('room chat: accept only real senders and bounded, visible, single-line text',()=>{
  const game=new Game('123456');
  game.join('a','小明');
  game.command('a',{type:'setup',bots:1});
  for (const id of ['bot0','absent']) assert.ok(game.command(id,say('冒名'),0));
  for (const text of [null,{},'   ','\n\t\u200b\u200d\x00','🙂'.repeat(81)])
    assert.ok(game.command('a',say(text),0));
  assert.deepEqual(game.snapshot('a').chat,[]);
  assert.equal(game.command('a',{...say(' 你好\n\t\u202e世界\u0000 '),from:'bot0',name:'假名',id:101},0),'');
  assert.deepEqual(game.snapshot('a').chat,[{id:1,from:'a',name:'小明',text:'你好 世界'}]);
  assert.ok(game.command('a',say('刷屏'),CHAT_COOLDOWN-1));
  const emoji='🙂'.repeat(80);
  assert.equal(game.command('a',say(emoji),CHAT_COOLDOWN),'');
  assert.equal(game.snapshot('a',0,1).chat[0].text,emoji);
  assert.equal(game.snapshot('a',0,2).chat,undefined);
  assert.equal(game.snapshot('absent').chat,undefined);
  assert.equal(game.snapshot('bot0').chat,undefined);
  const practice=new Game();
  practice.join('me','我');
  assert.ok(practice.command('me',say('单机测试')));
  assert.equal(practice.snapshot('me').chat,undefined);
});

test('room chat: bounded history, old checkpoints, dead players, rematches and new arrivals',()=>{
  const original=new Game('123456');
  original.join('a','小明');
  const old=packGame(original);
  delete old.chat;
  delete old.players[0].chatFloor;
  const game=unpackGame(old);
  for (let i=1;i<=32;i++) assert.equal(game.command('a',say(String(i)),i*1000),'');
  assert.equal(game.snapshot('a').chat.length,30);
  assert.equal(game.snapshot('a').chat[0].id,3);
  game.join('b','小红');
  game.join('c','小白');
  assert.equal(game.command('a',{type:'start'},32100),'');
  assert.ok(game.command('a',say('冷却'),32200));
  assert.equal(game.command('b',say('出发'),32200),'');
  const restored=unpackGame(JSON.parse(JSON.stringify(packGame(game))));
  assert.deepEqual(restored.snapshot('b').chat.map(m=>m.id),[33]);
  const hunter=restored.humans.find(p=>p.role==='hunter');
  const blind=restored.snapshot(hunter.id,32200,32);
  assert.equal(blind.chat[0].text,'出发');
  assert.ok(blind.players.filter(p=>p.role==='hider').every(p=>!p.x&&!p.z));
  assert.ok(blind.players.every(p=>!('chatFloor' in p)&&!('lastChat' in p)));
  const huntAt=32100+HIDE_MS;
  restored.tick(huntAt);
  const dead=restored.humans.find(p=>p.role==='hider');
  dead.hp=0;
  assert.equal(restored.command(dead.id,say('加油'),huntAt),'');
  restored.finish('hunter');
  assert.equal(restored.command('a',say('再来一局'),huntAt+1000),'');
  restored.command('a',{type:'lobby'},huntAt+1500);
  restored.command('a',{type:'start'},huntAt+1600);
  assert.deepEqual(restored.snapshot('c').chat.map(m=>m.text),['出发','加油','再来一局']);
  for (const p of restored.humans) restored.leave(p.id);
  assert.deepEqual(restored.chat,[]);
});
