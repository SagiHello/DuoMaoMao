// Room state lives only for the lifetime of a session. The browser never supplies
// a player id, a position, a clock, a hit result or a role to the simulation.
import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';
import { randomInt } from 'node:crypto';
import { hostname, networkInterfaces } from 'node:os';
import { WebSocketServer, WebSocket } from 'ws';
import { Game } from './public/engine.mjs';

const root = await realpath(fileURLToPath(new URL('./public/', import.meta.url)));
const mime = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};

function localAddresses() {
  const interfaces=Object.entries(networkInterfaces());
  const ips=interfaces.flatMap(([id,records])=>records
    .filter(ip=>!ip.internal && ip.family==='IPv4')
    .map(ip=>({id,address:ip.address})));
  const physical=ips.filter(({id})=>/^(en|eth|wl|Wi-Fi|Ethernet)/i.test(id));
  const candidates=new Set(ips.filter(ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.address))
    .sort((a,b)=>+physical.includes(b)-Number(physical.includes(a)))
    .map(ip=>ip.address));
  if (/^[a-z\d-]+\.local$/i.test(hostname())) candidates.add(hostname());
  if (!candidates.size) for (const ip of physical) candidates.add(ip.address);
  return [...candidates].map(host=>'http://'+host+':'+server.address().port);
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow:'GET, HEAD' }).end();
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    const file = await realpath(resolve(root, path === '/' ? 'index.html' : '.' + path));
    if (!file.startsWith(root + sep)) return res.writeHead(404).end();
    const data = await readFile(file);
    const type = mime[extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''),
      'Content-Length': data.byteLength,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'GET' ? data : undefined);
  } catch {
    res.writeHead(404).end('Not Found');
  }
});

const rooms=new Map();
const sockets=new WebSocketServer({server,path:'/ws',maxPayload:4096});
sockets.on('error',err=>{
  console.error('游戏服务出错',err.message);
  process.exitCode=1;
});
let nextId=0;
function send(client,payload) {
  if (client.readyState===WebSocket.OPEN && client.bufferedAmount<256*1024) {
    client.send(JSON.stringify(payload));
    return true;
  }
  return false;
}
function error(client,message) { send(client,{type:'error',message}); }
function update(room,now=Date.now()) {
  for (const [id,client] of room.clients) {
    const state=room.game.snapshot(id,now,client.chatAfter,client.chatVersion);
    if (state.phase==='lobby' && client.local) state.invite=localAddresses()[0];
    // WebSocket delivery is ordered. If a frame was skipped under backpressure,
    // keep its messages eligible for the next snapshot.
    if (send(client,state)) client.chatAfter=room.game.chatId;
  }
}
function leave(client) {
  const room=client.room;
  if (!room) return;
  client.room=null;
  room.clients.delete(client.id);
  room.game.leave(client.id);
  if (!room.clients.size) rooms.delete(room.game.code);
  else update(room);
}
function enter(client,msg) {
  if (client.room) return error(client,'请先退出当前房间');
  const create=msg.type==='create';
  let room;
  if (create) {
    let code;
    do { code=String(randomInt(100000,1000000)); } while (rooms.has(code));
    room={game:new Game(code),clients:new Map()};
  } else {
    if (!['string','number'].includes(typeof msg.code)) return error(client,'请输入 6 位房间号');
    room=rooms.get(String(msg.code).trim());
    if (!room) return error(client,'房间不存在，请核对房间号和服务器地址');
  }
  const denied=room.game.join(client.id,msg.name)
    ||(create&&room.game.command(client.id,{type:'setup',map:msg.map}));
  if (denied) return error(client,denied);
  client.room=room;
  client.chatAfter=undefined;
  client.chatVersion=msg.chatVersion??1;
  room.clients.set(client.id,client);
  rooms.set(room.game.code,room);
  update(room);
}

sockets.on('connection',(client,req)=>{
  client.local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  client.id='p'+(++nextId);
  client.alive=true;
  client.on('pong',()=>{client.alive=true;});
  client.on('close',()=>leave(client));
  client.on('error',()=>client.terminate());
  let at=Date.now(),count=0;
  client.on('message',(data,binary)=>{
    const now=Date.now();
    if (now-at>=1000) {at=now;count=0;}
    if (++count>180) return;
    let msg;
    try { if (!binary) msg=JSON.parse(data.toString()); } catch { /* invalid request */ }
    if (!msg||typeof msg.type!=='string') return error(client,'请求无效');
    if (msg.type==='leave') return leave(client);
    if (msg.type==='create'||msg.type==='join') return enter(client,msg);
    const room=client.room;
    if (!room) return error(client,'请先加入房间');
    const phase=room.game.phase;
    const denied=room.game.command(client.id,msg,now);
    if (room.game.phase!==phase||(!denied&&msg.type!=='input')) update(room,now);
    if (denied) return error(client,denied);
  });
});

// Physics subdivides each interval into steps no larger than 1/60 s. Clients
// receive authoritative snapshots at 20 Hz and immediately after discrete events.
setInterval(()=>{
  const now=Date.now();
  for (const room of rooms.values()) {
    const g=room.game;
    if (g.phase==='hide'||g.phase==='hunt') {
      g.tick(now);
      update(room,now);
    }
  }
},50).unref();
setInterval(()=>{
  for (const client of sockets.clients) {
    if (!client.alive) client.terminate();
    else if (client.readyState===WebSocket.OPEN) {client.alive=false;client.ping();}
  }
},15000).unref();

server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>{
  console.log('本机游戏  http://localhost:'+server.address().port);
  for (const url of localAddresses()) console.log('局域网联机  '+url);
});
