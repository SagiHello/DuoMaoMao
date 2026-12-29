// A room is an ordered, transient simulation. Ordinary polls append and
// read their exact log prefix in one UPDATE. Chat and paint compare and swap
// a validated prefix. Workers never have to share process memory.
import { CHAT_HISTORY, Game, packGame, unpackGame, withEventSeed } from '../public/engine.mjs'

const TTL=120000, WARN_AFTER=5000, ACTIVE_ABSENCE=15000, LOBBY_ABSENCE=35000
const rand=()=>crypto.getRandomValues(new Uint32Array(1))[0]
const uuid=()=>crypto.randomUUID()
const unique=()=>uuid().replaceAll('-','')
const missing='房间不存在或已关闭，请核对邀请链接'
const expired='你已离开房间，请重新加入'
// A 1.1 worker broadcasts game.chat verbatim and numbers from its last id.
// Only mirror plain public entries that every current member can read.
function serialize(room){
  const {chat,...game}=packGame(room.game)
  const members=room.game.humans
  const visible=[],hidden=[]
  for(const m of chat){
    if((m.channel??'all')==='all'&&members.every(p=>p.hp!==0&&(!m.audience||m.audience.includes(p.id)||p.chatFloor>=m.id))){
      const {id,from,name,text}=m
      visible.push({id,from,name,text})
    }else hidden.push(m)
  }
  // An opaque cursor keeps numbering monotonic even when the last real
  // message was private. No author, recipients, role or text travel with it.
  if((visible.at(-1)?.id??0)<game.chatSerial)visible.push({id:game.chatSerial,channel:'cursor'})
  if(visible.length)game.chat=visible
  // Older compactors discard top-level messages but preserve unknown game fields.
  game.scopedChat=hidden
  return JSON.stringify({game,messages:chat,members:room.members,at:room.at})
}

function restore(before){
  const {scopedChat,...checkpoint}=before.game
  const game=unpackGame(checkpoint)
  if(before.messages)game.chat=before.messages
  if(scopedChat?.length||game.chat.some(m=>m.channel==='cursor')){
    // An intermediate worker can copy the projection back into messages.
    // Merge missing entries even if the last message happened to be public.
    const entries=new Map(scopedChat?.map(m=>[m.id,m]))
    for(const m of game.chat)if(m.channel!=='cursor')entries.set(m.id,m)
    game.chat=[...entries.values()].sort((a,b)=>a.id-b.id).slice(-CHAT_HISTORY)
  }else if(!scopedChat&&!before.messages&&game.chat.length&&game.chat.at(-1).id<=game.chatSerial){
    // Repair a pre-fix legacy rewrite that restarted at one. Do this only
    // once, never to a mirror that already contains the original entries.
    for(const m of game.chat)m.id+=game.chatSerial
  }
  return {game,members:before.members,at:before.at}
}
const active=g=>g.phase==='hunt'||g.phase==='hide'
const paints=cmd=>cmd.type==='skin'&&cmd.paint!==undefined

function advance(room,event,preparePublic=false) {
  const {members,game}=room
  // Packets from different regions may arrive slightly out of wall clock order.
  const at=room.at=Math.max(room.at,event.at)
  if(active(game)){
    // Keep jump and movement timing stable on longer round trips, but never
    // integrate an unattended tab's entire absence.
    for(let i=0;i<3&&active(game)&&at-game.at>220&&at-game.at<=850;i++)game.tick(game.at+200)
    game.tick(at)
  }
  // During play, allow several missed polls and transient network retries.
  // Keep the more generous grace period while players are inviting friends.
  const grace=active(game)?ACTIVE_ABSENCE:LOBBY_ABSENCE
  for(const [key,member] of Object.entries(members)){
    if(at-member.seen>grace){
      game.leave(member.id,'disconnect')
      delete members[key]
    }
  }
  if(!game.humans.length)return {error:missing}
  const {token,type}=event
  if(type==='join'){
    const error=game.join(event.id,event.name)
    if(error)return {error}
    members[token]={id:event.id,seq:0,seen:at}
    return {id:event.id,token}
  }
  const member=members[token]
  if(!member)return {error:expired}
  const {id}=member
  if(type==='leave'){
    game.leave(id)
    delete members[token]
    return {left:true}
  }
  member.seen=at
  if(event.seq>member.seq){
    member.seq=event.seq
    member.warning=''
    for(const cmd of event.commands){
      const command=cmd.type==='chat'&&cmd.channelText!==undefined?{...cmd,text:cmd.channelText}:cmd
      const painter=paints(cmd)?game.players.get(id):null
      const previous=painter?.paint
      const warning=game.command(id,command,at)
      if(warning)member.warning=warning
      // Keep the revision through clears and rematches. A peer can miss the
      // empty state between two drawings. Retries never advance it twice.
      else if(painter&&painter.paint!==previous)member.paintRev=(member.paintRev??0)+1
      else if(preparePublic&&cmd.type==='chat'&&game.chat.at(-1).channel==='all'&&game.humans.every(p=>p.hp!==0)){
        // Only a validated public message may be replayed as plain text.
        // In particular, a channel-less packet from a dead player is private.
        cmd.text=cmd.channelText
        delete cmd.channelText
      }
    }
  }
  return {id,warning:member.warning||undefined}
}

async function create(db,entry,ctx,now) {
  const id='p'+unique().slice(0,16),token=unique()
  const game=new Game()
  const err=game.join(id,entry.name)||game.command(id,{type:'setup',map:entry.map},now)
  if(err)return {error:err}
  const room={game,at:now,members:{[token]:{id,seq:0,seen:now}}}
  // Abandoned rooms stop accepting packets even before the periodic sweep.
  ctx.waitUntil(db.prepare('DELETE FROM rooms WHERE code IN (SELECT code FROM rooms WHERE touched < ? LIMIT 64)').bind(now-TTL).run())
  for(let trial=0;trial<5;trial++){
    game.code=String(100000+rand()%900000)
    const created=await db.prepare('INSERT OR IGNORE INTO rooms (code,revision,touched,snapshot) VALUES (?,?,?,?) RETURNING code')
      .bind(game.code,uuid(),now,serialize(room)).first()
    if(created)return {token,state:game.snapshot(id,now)}
  }
  return {error:'房间繁忙，请稍后重试'}
}

function packet(data,now){
  const event={at:now,seed:rand(),type:data.type}
  if(event.type==='join')return {...event,name:data.name,id:'p'+unique().slice(0,16),token:unique()}
  if(typeof data.token!=='string'||!/^[0-9a-f]{32}$/.test(data.token))return null
  event.token=data.token
  if(event.type==='leave')return event
  if(event.type!=='sync'||!Number.isSafeInteger(data.seq)||data.seq<=0||
      (data.round!==undefined&&!Number.isSafeInteger(data.round))||
      !Array.isArray(data.commands)||data.commands.length>10)return null
  event.seq=data.seq
  event.commands=[]
  for(const cmd of data.commands){
    if(!cmd||typeof cmd!=='object'||Array.isArray(cmd))return null
    switch(cmd.type){
      case 'input':case 'shoot':
        if([cmd.forward,cmd.right,cmd.yaw,cmd.pitch].some(x=>x!==undefined&&(!Number.isFinite(x)||Math.abs(x)>1e7)))return null
        event.commands.push({type:cmd.type,yaw:cmd.yaw,pitch:cmd.pitch,forward:cmd.forward,right:cmd.right,jump:cmd.jump===true})
        break
      case 'place': {
        const vector=v=>v&&[v.x,v.y,v.z].every(Number.isFinite)?{x:v.x,y:v.y,z:v.z}:null
        // A delayed drag can span the countdown, but never a rematch.
        const round=data.round!==undefined&&cmd.round!==undefined&&data.round!==cmd.round?-1:cmd.round??data.round
        event.commands.push({type:'place',eye:vector(cmd.eye),dir:vector(cmd.dir),yaw:cmd.yaw,round})
        break
      }
      case 'skin':event.commands.push({type:'skin',shape:cmd.shape,color:cmd.color,paint:cmd.paint,round:data.round});break
      case 'chat': {
        // Default to a protected payload until the simulation authorizes it.
        const text=cmd.channelText??cmd.text
        event.commands.push({type:'chat',channelText:typeof text==='string'?text:'',
          channel:cmd.channel,round:cmd.round})
        break
      }
      case 'setup':event.commands.push({type:'setup',map:cmd.map,bots:cmd.bots});break
      case 'start':case 'lobby':case 'skip':event.commands.push({type:cmd.type});break
      default:return null
    }
  }
  return event
}

async function compact(db,room,row){
  // Compare the revision, not the size: if packets arrived while we processed
  // the prefix, keep their suffix untouched. A competing compactor can win.
  const code=room.game.code
  if(!room.game.humans.length){
    await db.prepare('DELETE FROM rooms WHERE code=? AND revision=?').bind(code,row.revision).run()
    return
  }
  await db.prepare('UPDATE rooms SET revision=?,snapshot=?,inbox=substr(inbox,length(?)+1) WHERE code=? AND revision=?')
    .bind(uuid(),serialize(room),row.inbox,code,row.revision).run()
}

function replay(row){
  const before=JSON.parse(row.snapshot)
  const room=restore(before)
  let result
  if(row.inbox)for(const line of row.inbox.trimEnd().split('\n')){
    const e=JSON.parse(line)
    result=withEventSeed(e.seed,()=>advance(room,e))
  }
  return {room,result,since:before.at}
}

// Public-only workers ignore channels, deaths and round numbers. Validate
// against the exact log prefix before giving those workers a readable event.
// If another request wins the race, fall back to the protected append below.
async function appendValidated(db,code,event,now){
  for(let attempt=0;attempt<3;attempt++){
    const row=await db.prepare(`SELECT revision,snapshot,inbox FROM rooms
      WHERE code=? AND touched>? AND length(inbox)<131072
        AND (instr(snapshot,?)>0 OR instr(inbox,?)>0)`).bind(code,now-TTL,event.token,event.token).first()
    if(!row)return null
    const {room,since}=replay(row)
    const previous=room.game.chatId
    const candidate=structuredClone(event)
    const result=withEventSeed(event.seed,()=>advance(room,candidate,true))
    // Older workers cannot replay scoped text or validate drawings. Even
    // rejected paint must be consumed, or they could apply its base color.
    const privateChat=room.game.chatId>previous&&!candidate.commands.some(c=>c.type==='chat'&&c.text!==undefined)
    if(privateChat||candidate.commands.some(paints)){
      const saved=await db.prepare(`UPDATE rooms SET revision=?,snapshot=?,inbox='',touched=max(touched,?)
        WHERE code=? AND revision=? AND inbox=? RETURNING code`)
        .bind(uuid(),serialize(room),now,code,row.revision,row.inbox).first()
      if(!saved)continue
      return {room,result}
    }
    const text=JSON.stringify(candidate)+'\n'
    const saved=await db.prepare(`UPDATE rooms SET inbox=inbox||?, touched=max(touched,?)
      WHERE code=? AND revision=? AND inbox=? RETURNING code`)
      .bind(text,now,code,row.revision,row.inbox).first()
    if(!saved)continue
    row.inbox+=text
    return {row,room,since,result}
  }
  return null
}

export async function roomRequest(db,ctx,data,now=Date.now()){
  if(!data||typeof data!=='object')return {error:'无效的请求'}
  if(data.type==='create'||data.type==='join'){
    if(typeof data.name!=='string'||!data.name.trim()||data.name.length>48)return {error:'请输入有效昵称'}
    if(data.type==='create')return create(db,data,ctx,now)
  }
  const code=String(data.code)
  if(!/^[1-9]\d{5}$/.test(code))return {error:'请输入 6 位房间号'}
  const event=packet(data,now)
  if(!event)return {error:'无效的操作，请刷新页面'}
  const text=JSON.stringify(event)+'\n'
  const validate=event.commands?.some(c=>c.type==='chat'||paints(c))
  let applied=validate&&await appendValidated(db,code,event,now)
  const contention=validate&&!applied
  if(!applied){
    const row=await db.prepare(`UPDATE rooms SET inbox=inbox||?, touched=max(touched,?)
      WHERE code=? AND touched>? AND length(inbox)<131072
        AND (?=1 OR instr(snapshot,?)>0 OR instr(inbox,?)>0)
      RETURNING revision,snapshot,inbox`).bind(text,now,code,now-TTL,event.type==='join'?1:0,event.token,event.token).first()
    if(!row)return {error:event.type==='join'?missing:expired}
    applied={row,...replay(row)}
  }
  const {room,result,row,since}=applied
  if(row&&(contention||room.at-since>=150||row.inbox.length>=5000||event.type!=='sync'||!room.game.humans.length)){
    ctx.waitUntil(compact(db,room,row))
  }
  if(result.error||result.left)return result
  // The acknowledgement affects delivery only, never the replayed game.
  // Older clients do not request chat, so avoid resending history on every poll.
  const chatAfter=event.type==='join'?undefined:Number.isSafeInteger(data.chatAfter)?data.chatAfter:Infinity
  const state=room.game.snapshot(result.id,room.at,chatAfter,data.chatVersion??1)
  // Deduplicate only the viewer's filtered snapshot. A blind hunter must
  // receive neither drawings nor revisions. Legacy clients get full states.
  const ack=data.paintAck
  if(ack&&typeof ack==='object'&&!Array.isArray(ack)){
    for(const {id,paintRev} of Object.values(room.members)){
      if(!paintRev)continue
      const p=state.players.find(p=>p.id===id)
      if(!p?.paint)continue
      p.paintRev=paintRev
      if(ack[id]===paintRev)delete p.paint
    }
  }
  if(active(room.game)){
    // Do not reveal heartbeat timestamps, session tokens or hidden game data.
    // A short outage can still recover before the actual disconnect deadline.
    const waiting=Object.values(room.members).filter(m=>m.id!==result.id&&room.at-m.seen>=WARN_AFTER)
    if(waiting.length)state.waitingFor=waiting.map(m=>m.id)
  }
  return {token:result.token,state,warning:result.warning}
}

// An Origin contains only scheme, host and port, never a Pages project path.
const pagesOrigin='https://sagihello.github.io'
const siteOrigin='https://duomaomao-3d.rosyflour256.chatgpt.site'
export async function endpoint(request,env,ctx){
  const origin=request.headers.get('origin')
  const pages=origin===pagesOrigin
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'}
  const reply=(value,status=200)=>Response.json(value,{status,headers})
  if(!pages&&(request.headers.get('sec-fetch-site')==='cross-site'||
     (origin!==null&&origin!==siteOrigin&&origin!==new URL(request.url).origin))){
    return reply({error:'请从游戏页面发起请求'},403)
  }
  if(pages)headers['Access-Control-Allow-Origin']=pagesOrigin
  if(request.method==='OPTIONS'&&pages){
    const method=request.headers.get('access-control-request-method')
    const fields=request.headers.get('access-control-request-headers')||''
    if(method!=='POST'||(fields&&fields.trim().toLowerCase()!=='content-type')){
      return reply({error:'请使用游戏客户端'},403)
    }
    return new Response(null,{status:204,headers:{
      ...headers,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type',
      'Access-Control-Max-Age':'3600','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'
    }})
  }
  if(request.method!=='POST')return reply({error:'请使用游戏客户端'},405)
  const contentType=request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  // Only the trusted Pages client may submit a preflight-free leave. It still
  // needs the same room code and private session token as a JSON leave.
  const plainLeave=pages&&contentType==='text/plain'
  if(!plainLeave&&contentType!=='application/json')return reply({error:'消息格式不正确'},415)
  if(Number(request.headers.get('content-length'))>4096)return reply({error:'数据过长'},413)
  let data
  try{
    const body=await request.arrayBuffer()
    if(body.byteLength>4096)return reply({error:'数据过长'},413)
    data=JSON.parse(new TextDecoder().decode(body))
  }catch{return reply({error:'消息格式不正确'},400)}
  if(plainLeave&&data?.type!=='leave')return reply({error:'消息格式不正确'},415)
  try{
    return reply(await roomRequest(env.DB,ctx,data))
  }catch(err){
    console.error('Room operation failed',err.name,err.message?.slice(0,150))
    return reply({error:'服务器正在恢复，请稍后重试'},503)
  }
}
