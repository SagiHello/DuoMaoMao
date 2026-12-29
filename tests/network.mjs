// Explicit opt-in test. Starts a fresh Node server on an OS-assigned local
// port, exercises real WebSocket connections, then closes all sockets and exits.
// Run with: node --test tests/network.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const serverModule=fileURLToPath(new URL('../server.mjs',import.meta.url));
const send=(ws,msg)=>ws.send(JSON.stringify(msg));

function receive(ws,predicate) {
  return new Promise((resolve,reject)=>{
    function cleanup() {
      clearTimeout(timer);
      ws.off('message',onMessage);
      ws.off('close',onClose);
    }
    function onMessage(data) {
      const msg=JSON.parse(data.toString());
      if (predicate(msg)) {cleanup();resolve(msg);}
    }
    function onClose() {cleanup();reject(new Error('Unexpected server disconnect'));}
    const timer=setTimeout(()=>{cleanup();reject(new Error('Timed out waiting for game state'));},4000);
    ws.on('message',onMessage);
    ws.once('close',onClose);
  });
}

test('real 2- and 8-player rooms, hiding phase protection, capacity and host migration',async t=>{
  const server=spawn(process.execPath,[serverModule],{
    env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']
  });
  const clients=[];
  t.after(()=>{
    for (const ws of clients) ws.terminate();
    if (server.exitCode===null) server.kill();
  });
  const [output]=await Promise.race([
    once(server.stdout,'data'),
    once(server,'exit').then(()=>{throw new Error('Cannot start server. Check permission to bind a local port.');})
  ]);
  const port=output.toString().match(/localhost:(\d+)/)?.[1];
  assert.ok(port);
  async function connect() {
    const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');
    clients.push(ws);
    await once(ws,'open');
    return ws;
  }
  const request=async (ws,msg,pred=()=>true)=>{
    const received=receive(ws,pred);
    send(ws,msg);
    return received;
  };

  const a=await connect(),b=await connect();
  const pair=await request(a,{type:'create',name:'房主'});
  assert.match(pair.code,/^\d{6}$/);
  assert.deepEqual(pair.chat,[]);
  const early=await request(a,{type:'chat',text:'开房啦'});
  assert.equal(early.chat[0].id,1);
  const friend=await request(b,{type:'join',code:pair.code,name:'好友'});
  assert.equal(friend.players.length,2);
  assert.deepEqual(friend.chat,[]);
  const copied=receive(a,msg=>msg.chat?.length);
  const echo=await request(b,{type:'chat',from:pair.id,text:'  等我\n准备  '});
  assert.deepEqual(echo.chat,[{id:2,from:friend.id,name:'好友',text:'等我 准备'}]);
  assert.deepEqual((await copied).chat,echo.chat);
  const invalid=await request(b,{type:'chat',text:''},msg=>msg.type==='error');
  assert.match(invalid.message,/聊天/);
  const hide=await request(a,{type:'start'},msg=>msg.phase==='hide');
  assert.equal(hide.chat,undefined);
  assert.equal(hide.players.filter(p=>p.role==='hunter').length,1);
  const blocked=await request(a,{type:'skip'},msg=>msg.type==='error');
  assert.match(blocked.message,/单人练习/);
  const stillHiding=await receive(a,msg=>msg.phase==='hide');
  assert.ok(stillHiding.remaining>110000);
  assert.equal(stillHiding.bots,0);
  const victory=receive(b,msg=>msg.phase==='end');
  a.close();
  assert.equal((await victory).host,friend.id);
  b.close();

  const room=[];
  let code;
  for (let i=0;i<8;i++) {
    const ws=await connect();
    room.push(ws);
    const state=await request(ws,{type:i?'join':'create',code,name:'玩家'+i,chatVersion:2});
    assert.equal(state.players.length,i+1);
    code=state.code;
  }
  const extra=await request(await connect(),{type:'join',code,name:'玩家9'});
  assert.equal(extra.type,'error');
  const all=Promise.all(room.map(ws=>receive(ws,msg=>msg.phase==='hide')));
  send(room[0],{type:'start'});
  const states=await all;
  assert.equal(new Set(states.map(s=>s.id)).size,8);
  assert.equal(states[0].players.filter(p=>p.role==='hunter').length,2);
  assert.equal(states[0].players.filter(p=>p.role==='hider').length,6);
  const indexOf=role=>states.findIndex(s=>s.players.some(p=>p.id===s.id&&p.role===role));
  const hunter=room[indexOf('hunter')];
  const hider=room[indexOf('hider')];
  // Hunters never see a hider's pose during hide. Confirm channel filtering
  // by waiting for every client's first chat packet, then an ordered marker.
  const firstMessages=room.map(ws=>receive(ws,s=>s.chat?.length));
  const privateFrames=Promise.all(firstMessages);
  send(hider,{type:'chat',text:'队内讨论',channel:'team',round:states[0].round});
  await firstMessages[indexOf('hider')];
  send(hunter,{type:'chat',text:'开始吧',channel:'all',round:states[0].round});
  send(hunter,{type:'shoot'});
  const paint='18c6ad2BAIgRz.ffcd232CH1';
  const team=room.find((other,i)=>other!==hider&&states[i].players.find(p=>p.id===states[i].id).role==='hider');
  const painted=receive(team,s=>s.players?.some(p=>p.paint===paint));
  const state=await request(hider,{type:'skin',color:'#facade',shape:5,paint},s=>s.players?.some(p=>p.color==='#facade'));
  assert.equal((await painted).players.find(p=>p.id===state.id).paint,paint);
  for(const frame of await privateFrames){
    const me=frame.players.find(p=>p.id===frame.id);
    if(me.role==='hunter')assert.deepEqual(frame.chat.map(m=>[m.text,m.channel]),[['开始吧','all']]);
    else assert.deepEqual(frame.chat.map(m=>[m.text,m.channel]),[['队内讨论','team']]);
  }
  assert.equal(state.shots.length,0);
  const blind=await receive(hunter,msg=>msg.phase==='hide');
  assert.ok(blind.players.filter(p=>p.role==='hider').every(p=>p.shape===-1&&p.x===0&&p.z===0&&!p.paint));
  const transferred=receive(room[1],s=>s.players?.length===7);
  room[0].close();
  const after=await transferred;
  assert.equal(after.host,after.id);
  assert.equal(after.phase,'hide');
});
