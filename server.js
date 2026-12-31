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

// Everything in the public folder is served, so you can add your own pictures there.
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp',
};
const FILES = new Map();
for (const name of fs.readdirSync(path.join(__dirname, 'public'))) {
  const type = TYPES[path.extname(name).toLowerCase()];
  if (type) FILES.set('/' + name, { type, data: fs.readFileSync(path.join(__dirname, 'public', name)) });
}
FILES.set('/', FILES.get('/index.html'));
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
  await tg('setMyCommands', { commands: [
    { command: 'play', description: 'បើកបន្ទប់លេងបៀ' },
    { command: 'close', description: 'បិទបន្ទប់' },
  ] });
}

// One open room per chat: chat id -> { code, msg: invite message id, by: who sent /play }
const chats = new Map();

async function onUpdate(u) {
  const m = u.message;
  const cmd = m && /^\/(play|start|close)(?:@(\w+))?(?:\s|$)/.exec(m.text || '');
  if (!cmd || (cmd[2] && botUsername && cmd[2].toLowerCase() !== botUsername.toLowerCase())) return;
  const chat = m.chat.id, from = m.from ? m.from.id : 0, open = chats.get(chat);
  const say = (text, extra) => tg('sendMessage', {
    chat_id: chat, text, ...extra,
    ...(m.message_thread_id && m.is_topic_message ? { message_thread_id: m.message_thread_id } : {}),
  });

  if (cmd[1] === 'close') {
    if (!open) return say('មិនមានបន្ទប់កំពុងបើកទេ។ ផ្ញើ /play ដើម្បីបើកបន្ទប់ថ្មី។');
    const room = rooms.get(open.code);
    const online = room && [...room.players, ...room.watchers].some((p) => p.ws);
    const host = room && room.host();
    if (online && from !== open.by && !(host && host.id === 'tg' + from)) {
      return say('មានតែម្ចាស់បន្ទប់ទេដែលអាចបិទបន្ទប់បាន។');
    }
    closeRoom(open.code);
    return say('🔒 បន្ទប់បានបិទហើយ។ ផ្ញើ /play ដើម្បីបើកបន្ទប់ថ្មី។');
  }

  // /play again gives a fresh button to the same room and removes the old one.
  const code = open ? open.code : newCode();
  const entry = { code, by: open ? open.by : from, msg: 0 };
  chats.set(chat, entry);
  if (open && open.msg) tg('deleteMessage', { chat_id: chat, message_id: open.msg }).catch(() => {});
  const sent = await say(
    (open ? '🃏 ទៀនឡេន\nបន្ទប់នៅបើកនៅឡើយ! ចុចប៊ូតុងខាងក្រោមដើម្បីចូលលេង។'
      : '🃏 ទៀនឡេន\nបន្ទប់រួចរាល់ហើយ! ចុចប៊ូតុងខាងក្រោមដើម្បីចូលលេង។') + '\nបិទបន្ទប់៖ /close',
    { reply_markup: { inline_keyboard: [[{ text: 'ចូលលេង', url: `https://t.me/${botUsername}?startapp=${code}` }]] } },
  );
  entry.msg = sent.message_id;
}

// The room is gone: take the button off its invite message.
function forgetInvite(code) {
  for (const [chat, c] of chats) {
    if (c.code !== code) continue;
    chats.delete(chat);
    if (c.msg) tg('editMessageText', { chat_id: chat, message_id: c.msg, text: '🃏 ទៀនឡេន\n🔒 បន្ទប់នេះបានបិទហើយ។' }).catch(() => {});
  }
}

const closed = new Set(); // closed codes cannot be opened again from an old link
function closeRoom(code) {
  const room = rooms.get(code);
  if (room) {
    clearTimeout(room.timer);
    rooms.delete(code);
    for (const p of [...room.players, ...room.watchers]) {
      if (p.ws) { p.ws.room = null; send(p.ws, { t: 'closed' }); }
    }
  }
  closed.add(code);
  if (closed.size > 5000) closed.delete(closed.values().next().value);
  forgetInvite(code);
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
    const photo = /^https:\/\//.test(u.photo_url || '') && u.photo_url.length < 400 ? u.photo_url : '';
    return { id: 'tg' + u.id, name: cleanName(u.first_name), photo };
  } catch { return null; }
}
const MAX_WATCHERS = 10;
const cleanName = (s) => [...String(s || '').trim()].slice(0, 20).join('') || '?';
// Lifetime results are stored on the player's side (Telegram CloudStorage) and shown to the room.
function cleanStats(s) {
  const n = (x) => Math.min(1e6, Math.max(0, Math.floor(Number(x)) || 0));
  const games = n(s && s.games);
  return { games, wins: Math.min(games, n(s && s.wins)) };
}
const newPerson = (o) => ({
  key: crypto.randomBytes(6).toString('hex'), // public id, so Telegram ids are never sent to others
  photo: '', stats: null, ws: null, bot: false, gone: false, ok: false, wins: 0, ...o,
});

// ---------- Rooms (kept in memory) ----------
const rooms = new Map();
const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do c = Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join('');
  while (rooms.has(c) || closed.has(c));
  return c;
}

class Room {
  constructor(code) {
    this.code = code;
    this.players = [];  // people and computer players at the table, see newPerson()
    this.watchers = []; // people waiting in line; ok = the host lets them play
    this.hostId = null;
    this.chat = [];
    this.game = null;
    this.lastWinner = null;
    this.timer = null;
    this.deadline = 0;
    this.emptySince = Date.now();
  }
  get playing() { return !!this.game && !this.game.over; }
  // The room creator. If they are offline, someone else hosts until they return.
  host() {
    const on = (p) => p.ws && !p.bot;
    return this.players.find((p) => on(p) && p.id === this.hostId) || this.players.find(on) ||
      this.watchers.find(on) || this.players.find((p) => !p.bot);
  }
  person(ws) { return this.players.find((p) => p.ws === ws) || this.watchers.find((p) => p.ws === ws); }

  // First person in line who is online and allowed to play.
  nextInLine() {
    const host = this.host();
    return this.watchers.find((w) => w.ws && (w.ok || w === host));
  }
  seat(i, w) {
    this.watchers = this.watchers.filter((x) => x !== w);
    w.ok = false;
    this.players[i] = w;
    this.game = null;
  }
  // Between games: allowed people take free seats first, then computer players' seats.
  fillSeats() {
    let w;
    while (!this.playing && (w = this.nextInLine())) {
      let i = this.players.length;
      if (i >= 4) i = this.players.map((p) => p.bot).lastIndexOf(true);
      if (i < 0) return;
      this.seat(i, w);
    }
  }

  allow(key, ok) {
    const w = this.watchers.find((x) => x.key === key);
    if (!w) return null;
    w.ok = !!ok;
    if (!this.game) this.fillSeats(); // during a game or its results, wait for the next one
    this.sync();
    return null;
  }

  join(user, ws) {
    let p = [...this.players, ...this.watchers].find((x) => x.id === user.id);
    if (p) {
      if (p.ws && p.ws !== ws) p.ws.close(4001, 'replaced');
      p.bot = p.gone = false; // back after leaving mid-game
    } else {
      p = newPerson({ id: user.id });
      if (!this.game && this.players.length < 4) this.players.push(p);
      else if (this.watchers.length < MAX_WATCHERS) this.watchers.push(p);
      else return 'full';
      if (!this.hostId) this.hostId = p.id;
    }
    Object.assign(p, { ws, name: user.name, photo: user.photo || '', stats: user.stats || p.stats });
    ws.room = this;
    send(ws, { t: 'chats', items: this.chat });
    this.sync();
    return null;
  }

  leave(ws) {
    const p = this.person(ws);
    ws.room = null;
    if (!p) return;
    p.ws = null;
    if (this.watchers.includes(p)) this.watchers = this.watchers.filter((x) => x !== p);
    else if (this.playing) { p.bot = p.gone = true; this.schedule(); } // the computer finishes this hand
    else { this.players = this.players.filter((x) => x !== p); this.game = null; }
    if (p.id === this.hostId) this.hostId = (this.host() || {}).id || null;
    this.fillSeats();
    this.sync();
  }

  dropped(ws) {
    const p = this.person(ws);
    if (!p) return;
    p.ws = null; // their place is kept so they can reconnect
    p.offSince = Date.now();
    if (this.playing) this.schedule();
    this.sync();
  }

  addBot() {
    if (this.playing) return 'in_progress';
    if (this.players.length >= 4) return 'full';
    this.game = null;
    const n = this.players.filter((p) => p.bot).length + 1;
    this.players.push(newPerson({ id: 'bot' + crypto.randomUUID(), name: 'Bot ' + n, bot: true }));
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
    const worstFirst = this.game ? this.game.finished.map((i) => this.players[i]).reverse() : [];
    // People who left or disconnected lose their seat, and allowed people come in.
    this.players = this.players.filter((p) => !p.gone && (p.bot || p.ws));
    this.fillSeats();
    // Still full: whoever finished last (never the host) swaps with the next allowed person.
    let w;
    while ((w = this.nextInLine())) {
      const out = worstFirst.find((p) => this.players.includes(p) && !p.bot && p !== this.host());
      if (!out) break;
      this.seat(this.players.indexOf(out), w);
      out.ok = false;
      this.watchers.push(out);
    }
    if (this.players.length < 2) { this.game = null; this.sync(); return 'need_players'; }
    const s = RULES.winnerStartsNext ? this.players.findIndex((p) => p.id === this.lastWinner) : -1;
    this.game = new Game(this.players.length, (n) => crypto.randomInt(n), s < 0 ? null : s);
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
    const item = { from: p.name, key: p.key, photo: p.photo, text, watcher: this.watchers.includes(p) };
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
      allowed: !!p.ok,
      watchers: this.watchers.map((x) => ({
        key: x.key, name: x.name, photo: x.photo, stats: x.stats, online: !!x.ws, ok: x.ok, wins: x.wins,
      })),
      players: this.players.map((x, i) => ({
        key: x.key, name: x.name, photo: x.photo, stats: x.stats, bot: x.bot, online: x.bot || !!x.ws, wins: x.wins, host: x === host,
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
    const stale = (w) => !w.ws && Date.now() - w.offSince > 3 * 60000;
    if (r.watchers.some(stale)) { r.watchers = r.watchers.filter((w) => !stale(w)); r.sync(); }
    if (r.emptySince && Date.now() - r.emptySince > 10 * 60000) {
      clearTimeout(r.timer);
      rooms.delete(code);
      forgetInvite(code);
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
  } else if (req.method === 'GET' && FILES.has(url)) {
    const { type, data } = FILES.get(url);
    const cache = type.startsWith('image/') ? 'public, max-age=3600' : 'no-cache';
    res.writeHead(200, { 'content-type': type, 'cache-control': cache }).end(data);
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
  if (m.t === 'stats') {
    ws.user.stats = cleanStats(m.stats);
    const p = ws.room && ws.room.person(ws);
    if (p) { p.stats = ws.user.stats; ws.room.sync(); }
    return null;
  }
  if (m.t === 'create' || m.t === 'join') {
    const code = m.t === 'create' ? newCode() : String(m.code || '').toUpperCase();
    if (!CODE_RE.test(code)) return 'no_room';
    if (closed.has(code)) return 'closed';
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
    case 'close': if (!isHost) return 'host_only'; closeRoom(room.code); return null;
    case 'start': return isHost ? room.start() : 'host_only';
    case 'addbot': return isHost ? room.addBot() : 'host_only';
    case 'allow': return isHost ? room.allow(m.key, m.ok) : 'host_only';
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
