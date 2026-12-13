// 狼人殺（標準版）— 多人連線伺服器：房間、遊戲流程、語音訊號轉送（Node.js + ws）
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const W = require('./public/engine.js');

const SERVER_VER = 1;
const PORT = process.env.PORT || 3000;
const TICK = +process.env.TICK || 400;
const OFFLINE_MS = process.env.OFFLINE_MS !== undefined ? +process.env.OFFLINE_MS : 20000;
if (process.env.WW_SCALE) { const f = +process.env.WW_SCALE; for (const k of Object.keys(W.D)) W.D[k] = Math.max(30, Math.round(W.D[k] * f)); }
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  let u;
  try { u = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { res.writeHead(400); return res.end(); }
  if (u === '/healthz') return res.end('ok');
  if (u === '/') u = '/index.html';
  const f = path.join(PUB, path.normalize(u));
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 16384 });
const rooms = new Map();  // code -> { st, active }
const conns = new Map();  // playerId -> ws
const where = new Map();  // playerId -> room code

const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(Object.assign({ sv: SERVER_VER }, o))); };
const humans = st => st.players.filter(p => !p.bot && !p.left);

function pushRoom(code) {
  const r = rooms.get(code); if (!r) return;
  const now = Date.now();
  humans(r.st).forEach(p => send(conns.get(p.id), { t: 'room', st: W.view(r.st, p.id, now) }));
}
function lobbyList() {
  return [...rooms.values()].filter(r => r.st.status === 'lobby').map(r => ({
    code: r.st.code, n: r.st.players.length, host: (r.st.players.find(p => p.id === r.st.host) || {}).name || ''
  }));
}
function pushLobby() {
  const m = { t: 'lobby', rooms: lobbyList() };
  for (const [id, ws] of conns) if (!where.has(id)) send(ws, m);
}
function closeRoom(code) {
  const r = rooms.get(code); if (!r) return;
  r.st.players.forEach(p => { if (where.get(p.id) === code) where.delete(p.id); });
  rooms.delete(code); pushLobby();
}
function removeFrom(code, id) {
  const r = rooms.get(code); if (!r) return;
  const st = r.st; where.delete(id);
  st.voiceOn = (st.voiceOn || []).filter(x => x !== id);
  const i = st.players.findIndex(p => p.id === id); if (i < 0) return;
  if (st.status === 'lobby') st.players.splice(i, 1);
  else { const p = st.players[i]; p.online = false; p.left = true; p.auto = true; p.offAt = 0; }
  const hs = humans(st);
  if (!hs.length) return closeRoom(code);
  if (st.host === id) st.host = hs[0].id;
  pushRoom(code); pushLobby();
}
function uniqueName(st, name) {
  const used = new Set(st.players.map(p => p.name.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let k = 2; k < 100; k++) { const n = name.slice(0, 10) + k; if (!used.has(n.toLowerCase())) return n; }
  return name.slice(0, 8) + Math.floor(100 + Math.random() * 900);
}

function handle(ws, m) {
  if (!m || m.t === 'ping') return;
  if (m.t === 'hello') {
    if (typeof m.id !== 'string' || m.id.length < 6 || m.id.length > 48) return;
    ws.id = m.id;
    const old = conns.get(m.id); conns.set(m.id, ws);
    if (old && old !== ws) { try { old.close(); } catch (e) {} }
    const code = where.get(m.id), r = code && rooms.get(code);
    const p = r && r.st.players.find(x => x.id === m.id);
    if (p) { p.online = true; p.auto = false; delete p.offAt; pushRoom(code); }
    else { where.delete(m.id); send(ws, { t: 'lobby', rooms: lobbyList() }); }
    return;
  }
  if (!ws.id) return;
  const id = ws.id, name = String(m.name || '').trim().slice(0, 12) || '玩家';
  const code = where.get(id), r = code && rooms.get(code), st = r && r.st;
  switch (m.t) {
    case 'create': {
      if (r) return;
      if (rooms.size >= 200) return send(ws, { t: 'err', m: '伺服器房間已滿，請稍後再試' });
      let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c));
      rooms.set(c, { st: { code: c, host: id, status: 'lobby', players: [{ id, name, online: true }], log: [], voiceOn: [] }, active: Date.now() });
      where.set(id, c); pushRoom(c); pushLobby(); return;
    }
    case 'join': {
      if (r) return;
      const t = rooms.get(String(m.code));
      if (!t || t.st.status !== 'lobby') return send(ws, { t: 'err', m: '找不到這個房間，或遊戲已經開始' });
      if (t.st.players.length >= 12) return send(ws, { t: 'err', m: '房間已滿（最多 12 人）' });
      t.st.players.push({ id, name: uniqueName(t.st, name), online: true }); t.active = Date.now();
      where.set(id, t.st.code); pushRoom(t.st.code); pushLobby(); return;
    }
    case 'leave': {
      if (r) removeFrom(code, id);
      send(ws, { t: 'left' }); send(ws, { t: 'lobby', rooms: lobbyList() }); return;
    }
  }
  if (!st) return;
  r.active = Date.now();
  switch (m.t) {
    case 'addBot': {
      if (st.status !== 'lobby' || st.host !== id || st.players.length >= 12) return;
      const n = st.players.filter(p => p.bot).length + 1;
      st.players.push({ id: 'bot' + Math.random().toString(36).slice(2, 8), name: uniqueName(st, '🤖電腦' + n), bot: true, online: true }); break;
    }
    case 'delBot': {
      if (st.status !== 'lobby' || st.host !== id) return;
      const i = st.players.map(p => !!p.bot).lastIndexOf(true); if (i < 0) return;
      st.players.splice(i, 1); break;
    }
    case 'start':
      if (st.status !== 'lobby' || st.host !== id || st.players.length < 6 || st.players.length > 12) return;
      W.start(st, Date.now()); break;
    case 'again':
      if (st.status !== 'over' || st.host !== id) return;
      st.players = st.players.filter(p => !p.left).map(p => ({ id: p.id, name: p.name, bot: p.bot, online: p.online !== false }));
      st.status = 'lobby'; st.log = []; st.winner = ''; st.phase = 'lobby'; st.deadline = 0; break;
    case 'act':
      if (!m.d || typeof m.d !== 'object') return;
      if (!W.act(st, id, { a: String(m.d.a), target: m.d.target ? String(m.d.target) : null, use: m.d.use, on: !!m.d.on }, Date.now())) return;
      break;
    case 'voice': {
      const on = !!m.on, v = st.voiceOn = st.voiceOn || [];
      const has = v.includes(id);
      if (on && !has) v.push(id); else if (!on && has) v.splice(v.indexOf(id), 1); else return;
      break;
    }
    case 'rtc': {
      const to = String(m.to || '');
      if (where.get(to) !== code || to === id || !m.data || typeof m.data !== 'object') return;
      send(conns.get(to), { t: 'rtc', from: id, data: m.data }); return;
    }
    default: return;
  }
  pushRoom(code); pushLobby();
}

wss.on('connection', ws => {
  ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch (e) { return; } try { handle(ws, m); } catch (e) { console.error(e); } });
  ws.on('close', () => {
    if (!ws.id || conns.get(ws.id) !== ws) return;
    conns.delete(ws.id);
    const code = where.get(ws.id), r = code && rooms.get(code);
    const p = r && r.st.players.find(x => x.id === ws.id);
    if (p) { p.online = false; p.offAt = Date.now(); r.st.voiceOn = (r.st.voiceOn || []).filter(x => x !== ws.id); pushRoom(code); }
  });
  ws.on('error', () => {});
});

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of [...rooms]) {
    const st = r.st;
    if (now - r.active > 3 * 3600000 || (st.status === 'over' && now - r.active > 900000)) { closeRoom(code); continue; }
    if (st.status === 'lobby') {
      for (const p of st.players.slice()) if (!p.bot && p.online === false && now - p.offAt > 60000) removeFrom(code, p.id);
      continue;
    }
    if (st.status !== 'play') continue;
    let ch = false;
    for (const p of st.players) if (!p.bot && p.online === false && !p.auto && now - (p.offAt || 0) > OFFLINE_MS) { p.auto = true; ch = true; }
    try {
      if (W.tick(st, now)) ch = true;
      if (W.autoTick(st, now)) ch = true;
    } catch (e) { console.error('tick error', e); }
    if (ch) { r.active = now; pushRoom(code); }
  }
}, TICK);

server.listen(PORT, () => console.log('狼人殺 running on port ' + PORT));
