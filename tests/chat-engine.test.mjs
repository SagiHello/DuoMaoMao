import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game,packGame,unpackGame,CHAT_COOLDOWN,HIDE_MS} from '../public/engine.mjs';
import {RoomChat} from '../public/chat.mjs';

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
  assert.deepEqual(game.snapshot('a').chat,[{id:1,from:'a',name:'小明',text:'你好 世界',channel:'all'}]);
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
  assert.deepEqual(restored.snapshot(dead.id).chat.map(m=>m.channel),['dead']);
  restored.finish('hunter');
  assert.equal(restored.command(hunter.id,say('再来一局'),huntAt+1000),'');
  restored.command('a',{type:'lobby'},huntAt+1500);
  restored.command('a',{type:'start'},huntAt+1600);
  assert.deepEqual(restored.snapshot('c').chat.map(m=>m.text),dead.id==='c'?['出发']:['出发','再来一局']);
  for (const p of restored.humans) restored.leave(p.id);
  assert.deepEqual(restored.chat,[]);
});

test('chat: both teams, elimination and rematches enforce scope on the server',()=>{
  const game=new Game('243519');
  for (let i=0;i<6;i++) game.join('p'+i,'玩家'+i);
  const post=(p,channel,text,at=300,round=game.round)=>game.command(p.id,{
    type:'chat',channel,text,round,from:'p8',role:'hunter',hp:2,audience:game.humans.map(q=>q.id)
  },at);
  const inbox=p=>game.snapshot(p.id,100,0).chat??[];
  const texts=p=>inbox(p).map(m=>m.text);
  assert.ok(post(game.humans[0],'team','阵营',0));
  game.command(game.host,{type:'start'},0);
  const [a,b]=game.humans.filter(p=>p.role==='hunter');
  const [c,d,e,f]=game.humans.filter(p=>p.role==='hider');
  assert.equal(post(a,'team','猎手战术'),'');
  assert.equal(post(c,'team','火柴人战术'),'');
  assert.equal(post(b,'all','全体发言'),'');
  assert.ok(post(d,'dead','越权'));
  assert.ok(post(d,'bad','不存在'));
  assert.deepEqual(texts(b),['猎手战术','全体发言']);
  assert.deepEqual(texts(d),['火柴人战术','全体发言']);
  assert.deepEqual(Object.keys(inbox(d)[0]).sort(),['channel','from','id','name','text']);
  assert.equal(inbox(d)[0].from,c.id);
  assert.equal(inbox(d)[0].channel,'team');
  assert.deepEqual(game.snapshot(d.id,300,0,1).chat.map(m=>m.text),['全体发言']);
  assert.ok(!JSON.stringify(game.snapshot(a.id,300)).includes('火柴人战术'));
  game.tick(HIDE_MS);
  d.hp=0;
  assert.ok(post(d,'team','泄密',HIDE_MS));
  assert.ok(post(d,'all','泄密',HIDE_MS));
  assert.equal(post(d,'dead','淘汰消息',HIDE_MS),'');
  assert.deepEqual(texts(d),['淘汰消息']);
  assert.deepEqual(texts(e),['火柴人战术','全体发言']);
  e.hp=0;
  assert.deepEqual(texts(e),[],'no private backlog from before death');
  assert.equal(post(e,'dead','同伴',HIDE_MS+10),'');
  assert.equal(post(f,'all','仍在游戏',HIDE_MS+10),'');
  assert.deepEqual(texts(d),['淘汰消息','同伴']);
  assert.deepEqual(texts(e),['同伴']);
  assert.deepEqual(texts(f),['火柴人战术','全体发言','仍在游戏']);
  assert.equal(game.snapshot(b.id,0,3).chat[0].id,6);
  assert.equal(game.snapshot(d.id,0,5).chat,undefined);
  game.finish('hider');
  assert.ok(post(d,'all','结算泄密',HIDE_MS+1000));
  assert.equal(post(d,'dead','结算后',HIDE_MS+1000),'');
  assert.deepEqual(texts(e),['同伴','结算后']);
  assert.deepEqual(texts(b),['猎手战术','全体发言','仍在游戏']);
  game.command(game.host,{type:'lobby'},HIDE_MS+1100);
  assert.deepEqual(texts(e),['全体发言']);
  game.command(game.host,{type:'start'},HIDE_MS+1200);
  assert.ok(post(f,'team','积压的消息',HIDE_MS+2200,1));
  assert.ok(post(e,'dead','积压的消息',HIDE_MS+2200,1));
  for(const p of game.humans)assert.ok(inbox(p).every(m=>m.channel==='all'));
});

test('chat UI: unread counts and drafts are isolated and cleared on elimination',t=>{
  const nodes=new Map();
  function element(){
    return {
      dataset:{},hidden:true,children:[],labels:{},focus(){},remove(){},closest(){return get('hud');},
      append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},
      setAttribute(k,v){this.labels[k]=v;},
      querySelector(k){return this[k]??={};}
    };
  }
  function get(id){
    if(!nodes.has(id))nodes.set(id,element());
    return nodes.get(id);
  }
  const tabs=['all','team'].map(channel=>Object.assign(element(),{dataset:{channel}}));
  get('chatTabs').querySelectorAll=()=>tabs;
  globalThis.document={getElementById:get,createElement:element};
  globalThis.window={};
  const sent=[];
  const chat=new RoomChat(m=>sent.push(m),()=>{});
  t.after(()=>{chat.reset();delete globalThis.document;delete globalThis.window;});
  const room=(hp,round=1,messages=[])=>({id:'me',phase:'hunt',round,players:[{id:'me',hp}],chatVersion:2,chat:messages});
  const own=get('chatInput');
  chat.receive(room(2));
  chat.open();
  assert.equal(get('chatTabs').hidden,false);
  own.value='全体草稿';
  const msg={id:1,from:'peer',name:'队友',channel:'team',text:'队友留言'};
  chat.receive(room(2,1,[msg,msg]));
  assert.equal(tabs[1].b.textContent,'1');
  assert.equal(chat.log.children.length,0);
  tabs[1].onclick();
  assert.equal(own.value,'');
  assert.equal(chat.badge.hidden,true);
  assert.equal(chat.log.children.length,1);
  own.value='队内草稿';
  tabs[0].onclick();
  assert.equal(own.value,'全体草稿');
  tabs[1].onclick();
  assert.equal(own.value,'队内草稿');
  own.oncompositionstart();
  chat.submit();
  assert.deepEqual(sent,[]);
  chat.receive(room(0));
  assert.equal(get('chatTabs').hidden,true);
  assert.equal(chat.log.children.length,0);
  assert.equal(own.value,'');
  chat.open();
  chat.select('all');
  own.value='加油';
  chat.submit();
  assert.deepEqual(sent,[{type:'chat',text:'加油',channel:'dead',round:1}]);
  chat.receive(room(0,1,[{...msg,channel:'dead',id:2}]));
  assert.equal(chat.preview.hidden,false);
  chat.receive(room(2,2));
  assert.equal(chat.channel,'all');
  assert.equal(chat.log.children.length,0);
  assert.equal(chat.preview.textContent,'');
  assert.equal(chat.badge.hidden,true);
});
