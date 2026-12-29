const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');
const jwt = require('jsonwebtoken');

const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const H='a'.repeat(24),G='b'.repeat(24),PUB='c'.repeat(24),PRIV='d'.repeat(24);
const tok=(id)=>jwt.sign({id},'t');
function client(token){return new Promise(res=>{const ws=new WebSocket('ws://localhost:5099/socket.io/?EIO=4&transport=websocket');
 const c={ev:[],emit:(...a)=>ws.send('42'+JSON.stringify(a)),close:()=>ws.close(),get:n=>c.ev.filter(e=>e[0]===n).map(e=>e[1])};
 ws.onmessage=({data})=>{if(data[0]==='0')ws.send('40'+JSON.stringify(token?{token}:{}));
  else if(data.startsWith('40'))res(c); else if(data.startsWith('44'))res(null); else if(data==='2')ws.send('3'); else if(data.startsWith('42'))c.ev.push(JSON.parse(data.slice(2)));};});}
const api=(path,body,token)=>fetch('http://localhost:5099/api'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token&&{authorization:'Bearer '+token})},body:body===undefined?undefined:JSON.stringify(body)});
test('socket and REST rules', { timeout: 30000 }, async () => {
  const srv = spawn('node', ['-r', './test/stub.js', 'server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, JWT_SECRET: 't', PORT: '5099' }
  });
  const ok = (name, condition) => assert.ok(condition, name);
  try {
    await wait(1500);

 ok('WP-02 anonymous socket refused',await client()===null);
 const h=await client(tok(H)),g=await client(tok(G));
 for(const e of ['join_room','chat_message','playback_update','video_update','seek_update','leave_room','request_sync']){g.emit(e);g.emit(e,null);g.emit(e,5);g.emit(e,{});}
 await wait(300);ok('WP-01 empty payloads do not crash',srv.exitCode===null);
 g.emit('join_room',{roomId:PRIV});await wait(200);ok('WP-02 private room refused',/private/.test(g.get('room_error').at(-1)?.error));
 h.emit('join_room',{roomId:PUB});await wait(100);g.emit('join_room',{roomId:PUB});await wait(200);
 ok('WP-02 host/guest flags',h.get('room_state')[0].isHost&&!g.get('room_state')[0].isHost);
 ok('WP-11 members_update on join',g.get('members_update').at(-1).members.length===2);
 g.emit('video_update',{url:'https://www.youtube.com/embed/dQw4w9WgXcQ'});h.emit('video_update',{url:'https://evil.example/x'});await wait(200);
 ok('WP-02 guest and outside URL rejected',g.get('video_update').length===0);
 h.emit('video_update',{url:'https://www.youtube.com/embed/dQw4w9WgXcQ'});await wait(200);ok('host can set video',g.get('video_update').length===1);
 await wait(600);const n=g.get('playback_update').length;
 h.emit('playback_update',{playback:{isPlaying:true,position:10}});h.emit('playback_update',{playback:{isPlaying:false,position:42}});await wait(800);
 const p=g.get('playback_update').slice(n);ok('WP-08 last event delivered',p.length===2&&p[1].position===42&&!p[1].isPlaying);
 g.emit('chat_message',{message:{text:' hi ',user:{username:'host'}}});g.emit('chat_message',{message:{}});g.emit('chat_message',{message:{text:'x'.repeat(501)}});await wait(200);
 const m=h.get('chat_message');ok('WP-06 server-built message',m.length===1&&m[0].user.username==='guest'&&m[0].text==='hi');
 h.close();await wait(200);ok('host reassigned',g.get('host_assigned').length===1);
 let r=await api('/rooms/join',{code:'BBBBB'},tok(G));ok('WP-03 join by code',r.status===200&&(await r.json()).room._id===PRIV);
 r=await api('/rooms/'+PUB,undefined,tok(G));ok('WP-11 GET room',r.status===200);
 r=await api('/auth/register',{username:'abc',email:'notanemail',password:'1'});ok('WP-09 bad register 400',r.status===400);
 r=await api('/auth/login',{emailOrUsername:{$ne:null},password:'x'});ok('WP-09 operator login 400',r.status===400);
 
 r=await fetch('http://localhost:5099/api/auth/login',{method:'OPTIONS',headers:{origin:'http://evil.test','access-control-request-method':'POST'}});ok('WP-14 unknown origin not allowed',!r.headers.get('access-control-allow-origin'));

    g.close();
  } finally {
    srv.kill();
  }
});
