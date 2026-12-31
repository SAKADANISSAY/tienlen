'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, RULES } = require('./game');

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const DEV = process.env.DEV === '1'; // lets you play in a normal browser without Telegram
if (!BOT_TOKEN && !DEV) {
  console.error('BOT_TOKEN is missing. Set it, or use DEV=1 for local testing.');
  process.exit(1);
}

const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const WEBHOOK_SECRET = crypto.createHash('sha256').update('hook:' + BOT_TOKEN).digest('hex');
let botUsername = '';

// ---------- Telegram ----------
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}

async function setupBot() {
  botUsername = (await tg('getMe')).username;
  console.log('Bot: @' + botUsername);
  if (!PUBLIC_URL) return console.warn('PUBLIC_URL is not set, so /play will not work.');
  await tg('setWebhook', {
    url: PUBLIC_URL + '/telegram', secret_token: WEBHOOK_SECRET, allowed_updates: ['message'],
  });
  await tg('setMyCommands', { commands: [{ command: 'play', description: 'បង្កើតបន្ទប់លេងបៀ' }] });
}

async function onUpdate(u) {
  const m = u.message;
  if (!m || !/^\/(play|start)(@\w+)?(\s|$)/.test(m.text || '')) return;
  const url = `https://t.me/${botUsername}?startapp=${newCode()}`;
  await tg('sendMessage', {
    chat_id: m.chat.id,
    ...(m.message_thread_id && m.is_topic_message ? { message_thread_id: m.message_thread_id } : {}),
    text: '🃏 ទៀនឡេន\nបន្ទប់រួចរាល់ហើយ! ចុចប៊ូតុងខាងក្រោមដើម្បីចូលលេង។',
    reply_markup: { inline_keyboard: [[{ text: 'ចូលលេង', url }]] },
  });
}

// Proves the player really is that Telegram user.
function verifyInitData(initData) {
  const p = new URLSearchParams(String(initData || ''));
  const hash = p.get('hash') || '';
  p.delete('hash');
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const want = crypto.createHmac('sha256', key).update(check).digest();
  const got = Buffer.from(hash, 'hex');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date')) > 86400) return null;
  try {
    const u = JSON.parse(p.get('user'));
    return { id: 'tg' + u.id, name: cleanName(u.first_name) };
  } catch { return null; }
}
const MAX_WATCHERS = 10;
const cleanName = (s) => [...String(s || '').trim()].slice(0, 20).join('') || '?';

// ---------- Rooms (kept in memory) ----------
const rooms = new Map();
const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do c = Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join('');
  while (rooms.has(c));
  return c;
}

class Room {
  constructor(code) {
    this.code = code;
    this.players = []; // { id, name, ws, bot, gone, wins }
    this.watchers = []; // { id, name, ws } in waiting order
    this.chat = [];
    this.game = null;
    this.lastWinner = null;
    this.timer = null;
    this.deadline = 0;
    this.emptySince = Date.now();
  }
  get playing() { return !!this.game && !this.game.over; }
  host() {
    return this.players.find((p) => !p.bot && p.ws) || this.watchers[0] || this.players.find((p) => !p.bot);
  }
  person(ws) { return this.players.find((p) => p.ws === ws) || this.watchers.find((p) => p.ws === ws); }

  // Between games: waiting viewers take free seats first, then computer players' seats.
  fillSeats() {
    if (this.playing) return;
    while (this.watchers.length) {
      let i = this.players.length;
      if (i >= 4) i = this.players.map((p) => p.bot).lastIndexOf(true);
      if (i < 0) return;
      const { id, name, ws } = this.watchers.shift();
      this.players[i] = { id, name, ws, bot: false, gone: false, wins: 0 };
      this.game = null;
    }
  }

  join(user, ws) {
    let p = this.players.find((x) => x.id === user.id);
    if (p) {
      if (p.ws && p.ws !== ws) p.ws.close(4001, 'replaced');
      p.ws = ws;
      p.bot = p.gone = false; // back after leaving mid-game
    } else if ((p = this.watchers.find((x) => x.id === user.id))) {
      if (p.ws !== ws) p.ws.close(4001, 'replaced');
      p.ws = ws;
    } else {
      if (this.watchers.length >= MAX_WATCHERS) return 'full';
      this.watchers.push({ id: user.id, name: user.name, ws });
      if (!this.game) this.fillSeats(); // while results are showing, wait for the next game
    }
    ws.room = this;
    send(ws, { t: 'chats', items: this.chat });
    this.sync();
    return null;
  }

  leave(ws) {
    const p = this.players.find((x) => x.ws === ws);
    ws.room = null;
    if (!p) {
      this.watchers = this.watchers.filter((x) => x.ws !== ws);
      this.sync();
      return;
    }
    p.ws = null;
    if (this.playing) p.bot = p.gone = true; // the computer finishes this hand
    else { this.players = this.players.filter((x) => x !== p); this.game = null; this.fillSeats(); }
    if (this.playing) this.schedule();
    this.sync();
  }

  dropped(ws) {
    const p = this.players.find((x) => x.ws === ws);
    if (!p) { this.leave(ws); return; }
    p.ws = null; // the seat is kept so they can reconnect
    if (this.playing) this.schedule();
    this.sync();
  }

  addBot() {
    if (this.playing) return 'in_progress';
    if (this.players.length >= 4) return 'full';
    this.game = null;
    this.fillSeats();
    if (this.players.length >= 4) { this.sync(); return null; }
    const n = this.players.filter((p) => p.bot).length + 1;
    this.players.push({ id: 'bot' + crypto.randomUUID(), name: '🤖 ' + n, ws: null, bot: true, wins: 0 });
    this.sync();
    return null;
  }

  removeBot() {
    if (this.playing) return 'in_progress';
    const i = this.players.map((p) => p.bot).lastIndexOf(true);
    if (i >= 0) { this.players.splice(i, 1); this.game = null; this.fillSeats(); this.sync(); }
    return null;
  }

  start() {
    if (this.playing) return 'in_progress';
    // People who left or disconnected lose their seat, and waiting viewers come in.
    this.players = this.players.filter((p) => !p.gone && (p.bot || p.ws));
    this.fillSeats();
    if (this.players.length < 2) { this.game = null; this.sync(); return 'need_players'; }
    const w = RULES.winnerStartsNext ? this.players.findIndex((p) => p.id === this.lastWinner) : -1;
    this.game = new Game(this.players.length, (n) => crypto.randomInt(n), w < 0 ? null : w);
    this.schedule();
    this.sync();
    return null;
  }

  act(seat, cards) {
    const g = this.game;
    if (!this.playing) return 'not_your_turn';
    const err = cards ? g.play(seat, cards) : g.pass(seat);
    if (err) return err;
    if (g.over) {
      const w = this.players[g.finished[0]];
      w.wins++;
      this.lastWinner = w.id;
    }
    this.schedule();
    this.sync();
    return null;
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.playing) return;
    const seat = this.game.turn;
    const p = this.players[seat];
    const ms = p.bot ? 1200 : (p.ws ? RULES.turnSeconds : 10) * 1000;
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => {
      const g = this.game;
      if (p.bot) this.act(seat, g.botMove(seat));
      else this.act(seat, g.last ? null : [g.hands[seat][0]]); // time is up
    }, ms);
  }

  say(ws, text) {
    const p = this.person(ws);
    text = [...String(text || '').replace(/\s+/g, ' ').trim()].slice(0, 100).join('');
    if (!p || !text) return null;
    if (Date.now() - (ws.lastSaid || 0) < 700) return 'slow';
    ws.lastSaid = Date.now();
    const item = { from: p.name, text, watcher: this.watchers.includes(p) };
    this.chat.push(item);
    if (this.chat.length > 40) this.chat.shift();
    for (const x of [...this.players, ...this.watchers]) if (x.ws) send(x.ws, { t: 'chat', item });
    return null;
  }

  view(p) {
    const g = this.game;
    const me = this.players.indexOf(p);
    const host = this.host();
    return {
      t: 'state', code: this.code, phase: !g ? 'lobby' : g.over ? 'over' : 'playing',
      me, isHost: host === p, // me is -1 for viewers
      queue: this.watchers.indexOf(p) + 1,
      watchers: this.watchers.map((x) => x.name),
      players: this.players.map((x, i) => ({
        name: x.name, bot: x.bot, online: x.bot || !!x.ws, wins: x.wins, host: x === host,
        count: g ? g.hands[i].length : 0,
        passed: g ? g.passed.has(i) : false,
        place: g ? g.finished.indexOf(i) + 1 : 0,
      })),
      hand: g && me >= 0 ? g.hands[me] : [],
      turn: g ? g.turn : null,
      free: g ? !g.last : false,
      mustInclude: g && me >= 0 ? g.mustInclude : null,
      table: g ? g.table : [], tableBy: g ? g.tableBy : null,
      msLeft: this.playing ? Math.max(0, this.deadline - Date.now()) : 0,
      turnMs: RULES.turnSeconds * 1000,
    };
  }

  sync() {
    const all = [...this.players, ...this.watchers];
    if (all.some((p) => p.ws)) this.emptySince = 0;
    else if (!this.emptySince) this.emptySince = Date.now();
    for (const p of all) if (p.ws) send(p.ws, this.view(p));
  }
}

setInterval(() => {
  for (const [code, r] of rooms) {
    if (r.emptySince && Date.now() - r.emptySince > 10 * 60000) {
      clearTimeout(r.timer);
      rooms.delete(code);
    }
  }
}, 60000).unref();

// ---------- HTTP ----------
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'POST' && url === '/telegram') {
    if (!BOT_TOKEN || req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) {
      res.writeHead(403).end();
      return;
    }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      res.writeHead(200).end();
      Promise.resolve().then(() => onUpdate(JSON.parse(body))).catch((e) => console.error(e.message));
    });
  } else if (url === '/health') {
    res.writeHead(200).end('ok');
  } else if (req.method === 'GET' && url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(INDEX);
  } else {
    res.writeHead(404).end();
  }
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, maxPayload: 8192 });
function send(ws, o) { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }

function handle(ws, m) {
  if (m.t === 'ping') return null;
  if (m.t === 'auth') {
    if (ws.user) return null;
    ws.user = BOT_TOKEN ? verifyInitData(m.initData) : null;
    if (!ws.user && DEV) ws.user = { id: 'dev:' + cleanName(m.name), name: cleanName(m.name) };
    if (!ws.user) return 'auth';
    send(ws, { t: 'me', bot: botUsername });
    return null;
  }
  if (!ws.user) return 'auth';
  if (m.t === 'create' || m.t === 'join') {
    const code = m.t === 'create' ? newCode() : String(m.code || '').toUpperCase();
    if (!CODE_RE.test(code)) return 'no_room';
    // Invite links may open a room again after the server slept.
    if (!rooms.has(code)) {
      if (m.t === 'join' && !m.invite) return 'no_room';
      rooms.set(code, new Room(code));
    }
    const room = rooms.get(code);
    if (ws.room && ws.room !== room) ws.room.leave(ws);
    return room.join(ws.user, ws);
  }
  const room = ws.room;
  if (!room) return 'no_room';
  const seat = room.players.findIndex((p) => p.ws === ws);
  const host = room.host();
  const isHost = !!host && host.ws === ws;
  switch (m.t) {
    case 'leave': room.leave(ws); send(ws, { t: 'left' }); return null;
    case 'start': return isHost ? room.start() : 'host_only';
    case 'addbot': return isHost ? room.addBot() : 'host_only';
    case 'removebot': return isHost ? room.removeBot() : 'host_only';
    case 'play': return Array.isArray(m.cards) ? room.act(seat, m.cards) : 'invalid';
    case 'pass': return room.act(seat, null);
    case 'chat': return room.say(ws, m.text);
    default: return null;
  }
}

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const err = handle(ws, m);
    if (err) send(ws, { t: 'err', code: err });
  });
  ws.on('close', () => { if (ws.room) ws.room.dropped(ws); });
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 30000).unref();

server.listen(PORT, () => {
  console.log('Listening on ' + PORT);
  if (BOT_TOKEN) setupBot().catch((e) => console.error('Telegram setup failed:', e.message));
});
