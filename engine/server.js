// Genshin Chat Overlay - server
// Satu server melayani banyak streamer. Tiap username TikTok punya satu koneksi
// yang dipakai bersama oleh semua overlay yang membuka username itu.
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { TikTokLiveConnection, WebcastEvent, ControlEvent, RoomIdRouteConfig } = require('tiktok-live-connector');
// Fallback Euler Stream untuk mencari Room ID butuh paket Business; matikan kecuali punya kuncinya.
if (RoomIdRouteConfig && !process.env.SIGN_API_KEY) RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = true;

const PORT = process.env.PORT || 3000;
const IDLE_MS = 60_000;          // putus dari TikTok kalau tidak ada overlay terbuka selama 1 menit
const RETRY_MS = [5e3, 15e3, 30e3, 60e3];

const app = express();
// ---------- tampilan per akun ----------
// Dashboard menyimpan tampilan di sini, jadi link di OBS tidak perlu diganti.
// Overlay yang terbuka memuat ulang dirinya sendiri saat tampilannya (atau file-nya) berubah.
const PUB = path.join(__dirname, 'public');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const CFG_FILE = path.join(DATA, 'config.json');
// gift & follow memakai alert.html yang sama, isinya dipisah. 'alert' = link lama, isinya dua-duanya.
const KINDS = { chat: 'overlay.html', gift: 'gift.html', follow: 'follow.html', alert: 'alert.html', top: 'leaderboard.html', view: 'viewers.html', song: 'lagu.html' };
const FILE = (k) => (k === 'gift' || k === 'follow' ? 'alert.html' : KINDS[k]);
const LOOK = (k) => (k === 'gift' || k === 'follow' ? 'alert' : k); // tampilan yang dipakai
let configs = {};
try { configs = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')) || {}; } catch { /* belum ada */ }
const cfgOf = (u) => (Object.hasOwn(configs, u) ? configs[u] : null);
// Akun yang sedang dikaitkan di dashboard. Overlay selalu mengikuti akun ini, jadi link di OBS tetap sama
// walau ganti akun. '@' tidak mungkin ada di username, jadi aman dipakai sebagai kunci.
const ACTIVE = '@aktif';
const followed = (u) => cleanUser(configs[ACTIVE]) || u;
function revOf(user, kind) {
  const u = followed(user);
  const c = cfgOf(u), files = [FILE(kind), 'common.js'].map((f) => fs.statSync(path.join(PUB, f)).mtimeMs);
  return crypto.createHash('sha1').update(JSON.stringify([u, c && c.q[LOOK(kind)], files])).digest('hex').slice(0, 12);
}
for (const [kind, file] of Object.entries(KINDS)) {
  app.get('/' + file, (req, res, next) => {
    const url = new URL(req.url, 'http://x'), own = cleanUser(url.searchParams.get('u'));
    if (url.searchParams.get('demo') === '1' || url.searchParams.get('kunci') === '1') return FILE(kind) === file ? next() : res.redirect(`/alert.html?${url.searchParams}&isi=${kind}`);
    const u = followed(own), c = cfgOf(u);
    const p = new URLSearchParams((c && c.q[LOOK(kind)]) || url.search);
    if (c && !c.q[LOOK(kind)] && c.state && c.state.s && c.state.s.style) p.set('style', c.state.s.style); // overlay baru yang belum pernah disimpan
    if (FILE(kind) !== file) p.set('isi', kind); p.set('u', u); p.delete('demo'); const q = String(p);
    const wait = u ? '' : 'setTimeout(()=>location.reload(),5000);'; // belum ada akun: cek lagi berkala
    const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
    const html = fs.readFileSync(path.join(PUB, FILE(kind)), 'utf8');
    res.set('cache-control', 'no-store').type('html')
      .send(html.replace('<head>', () => `<head><script>window.PARAMS=${js(q)};window.EC_REV=${js(revOf(u, kind))};${wait}</script>`));
  });
}
app.use(express.static(PUB));
app.get('/health', (_, res) => res.json({ ok: true, app: 'ElementChat', rooms: rooms.size }));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

/** username -> { conn, clients:Set, status, retry, idleTimer } */
const rooms = new Map();

const cleanUser = (u) => String(u || '').trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 24);
const pick = (...v) => v.find((x) => x !== undefined && x !== null && x !== '');

// Nama kolom mengikuti skema TikTok v3; nama lama tetap dibaca sebagai cadangan.
const img = (m) => (m && ((m.urlList && m.urlList[0]) || (m.urls && m.urls[0]) || (m.url && (Array.isArray(m.url) ? m.url[0] : m.url)) || (m.mUrls && m.mUrls[0]))) || '';

function userOf(d) {
  const u = d.user || {}, idt = d.userIdentity || u.userIdentity || {};
  const club = (u.fansClub && u.fansClub.data) || {};
  return {
    role: idt.isAnchor ? 'host' : idt.isModeratorOfAnchor ? 'mod' : idt.isSubscriberOfAnchor ? 'sub'
      : idt.isMutualFollowingWithAnchor ? 'friend' : idt.isFollowerOfAnchor ? 'follower' : 'viewer',
    fans: Number(club.level || (u.fansClubInfo && u.fansClubInfo.fansLevel)) || 0,
    id: pick(u.displayId, u.uniqueId, ''),
    name: pick(u.nickname, u.displayId, u.uniqueId, 'Traveler'),
    avatar: pick(img(u.avatarThumb), img(u.avatarMedium), img(u.profilePicture), ''),
  };
}

// ---------- profil akun (nama & foto) ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const profiles = new Map(); // username -> { at, data }
async function getProfile(username) {
  const hit = profiles.get(username);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  const r = await fetch(`https://www.tiktok.com/@${username}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12_000) });
  const m = (await r.text()).match(/id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s);
  const det = m && (JSON.parse(m[1]).__DEFAULT_SCOPE__ || {})['webapp.user-detail'];
  if (!det) throw new Error('profil tidak terbaca');
  const u = det.userInfo && det.userInfo.user;
  let data;
  if (u && u.uniqueId) data = { found: true, id: u.uniqueId, name: u.nickname || u.uniqueId, avatar: u.avatarMedium || u.avatarThumb || '' };
  else if ([10202, 10221, 10223].includes(det.statusCode)) data = { found: false };
  else throw new Error('status ' + det.statusCode);
  if (profiles.size > 500) profiles.clear();
  profiles.set(username, { at: Date.now(), data });
  return data;
}
app.get('/api/profile', async (req, res) => {
  const u = cleanUser(req.query.u);
  if (!u) return res.status(400).json({ error: 'username kosong' });
  try { res.json(await getProfile(u)); } catch (e) { console.warn(`[${u}] profil:`, e.message); res.status(502).json({ error: 'profil tidak terbaca' }); }
});

// ---------- simulasi: kirim event contoh ke overlay yang sedang terbuka (mis. di OBS) ----------
// Hanya dari komputer ini sendiri, supaya orang lain tidak bisa mengirim alert palsu.
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const localOnly = (req, res, next) => (LOCAL.has(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')
  ? next() : res.status(403).json({ error: 'hanya dari komputer ini' }));
const txt = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
const num = (v, max) => Math.min(max, Math.max(1, Math.floor(Number(v)) || 1));
app.post('/api/simulate', localOnly, express.json({ limit: '4kb' }), (req, res) => {
  const b = req.body || {}, m = b.event || {}, mu = m.user || {};
  if (!['chat', 'gift', 'follow', 'sub', 'share', 'join', 'like', 'viewers', 'req'].includes(m.type)) return res.status(400).json({ error: 'jenis event tidak dikenal' });
  const role = ['viewer', 'follower', 'friend', 'sub', 'mod', 'host'].includes(mu.role) ? mu.role : 'viewer';
  const ev = { type: m.type, user: { sim: true, id: 'sim:' + txt(mu.name, 40), name: txt(mu.name, 40) || 'Penonton', role, fans: Math.min(99, Math.max(0, Number(mu.fans) || 0)), avatar: '' } };
  if (m.type === 'chat') ev.text = txt(m.text, 200);
  if (m.type === 'req') ev.text = judulLagu(m.text) || 'Judul lagu';
  if (m.type === 'like') ev.count = num(m.count, 1000);
  if (m.type === 'viewers') { ev.sim = true; ev.now = num(m.now, 10_000_000); ev.total = num(m.total, 100_000_000); }
  if (m.type === 'gift') ev.gift = { name: txt((m.gift || {}).name, 40) || 'Gift', count: num((m.gift || {}).count, 9999), diamonds: num((m.gift || {}).diamonds, 100000), img: '' };
  const room = rooms.get(cleanUser(b.u));
  if (room) broadcast(room, ev);
  res.json({ overlays: room ? [...room.clients].filter((c) => !c.dash).length : 0 });
});

// ---------- simpan & kirim tampilan ke OBS ----------
app.get('/api/config', localOnly, (req, res) => res.json({ ...cfgOf(cleanUser(req.query.u)), active: followed(''), v: 2 }));
app.post('/api/config', localOnly, express.json({ limit: '32kb' }), (req, res) => {
  const b = req.body || {}, u = cleanUser(b.u); if (!u) return res.status(400).json({ error: 'username kosong' });
  const q = {}; for (const k of ['chat', 'alert', 'top', 'view', 'song']) q[k] = txt((b.q || {})[k], 4000);
  configs[ACTIVE] = u; pusat.pingSoon();
  configs[u] = { q, state: b.state && typeof b.state === 'object' ? b.state : null };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(CFG_FILE + '.tmp', JSON.stringify(configs)); fs.renameSync(CFG_FILE + '.tmp', CFG_FILE);
  isiVideo(u);
  let n = 0;
  for (const room of rooms.values()) for (const c of room.clients) if (!c.dash && c.readyState === 1) { n++; c.send(JSON.stringify({ type: 'cfg', rev: revOf(u, c.kind) })); }
  res.json({ ok: true, overlays: n });
});

// ---------- bahasa aplikasi: dibaca aplikasi desktop untuk menu di dekat jam ----------
app.post('/api/bahasa', localOnly, express.json({ limit: '1kb' }), (req, res) => {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'bahasa.txt'), (req.body || {}).l === 'en' ? 'en' : 'id'); res.json({ ok: true });
});

// ---------- menu Streamer ----------
const pusat = require('./streamer')({
  dir: DATA,
  async info() {
    const u = followed(''), room = rooms.get(u), c = cfgOf(u), p = u ? await getProfile(u).catch(() => null) : null;
    return { u, nama: (p && p.name) || u, foto: (p && p.avatar) || '', el: (c && c.state && c.state.s && c.state.s.style) || 'cryo', live: !!room && room.status === 'live', penonton: (room && room.viewers && room.viewers.now) || 0 };
  },
});
app.get('/api/streamer', localOnly, async (_, res) => res.json(await pusat.get()));
app.post('/api/streamer', localOnly, express.json({ limit: '1kb' }), async (req, res) => res.json(await pusat.set(req.body || {})));
// membuka live orang di browser biasa, bukan di dalam jendela aplikasi
app.post('/api/tonton', localOnly, express.json({ limit: '1kb' }), (req, res) => {
  const u = cleanUser((req.body || {}).u); if (!u) return res.status(400).json({ error: 'username kosong' });
  if (process.env.EC_APP !== '1') return res.json({ buka: false });
  bukaDiBrowser(`https://www.tiktok.com/@${u}/live`);
  res.json({ buka: true });
});
function bukaDiBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  require('child_process').spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

// ---------- request lagu (!play judul) ----------
const lagu = new Map(); // username -> { now, q, buka, no, at }
const MAKS_LAGU = 50;
function laguOf(username) {
  let d = lagu.get(username);
  if (d && Date.now() - d.at > 6 * 3600_000) d = null; // sisa live sebelumnya
  if (!d) { d = { now: null, q: [], buka: true, no: 0, at: Date.now() }; lagu.set(username, d); }
  return d;
}
const laguMsg = (username) => { const d = laguOf(username); return { type: 'lagu', now: d.now, q: d.q, buka: d.buka }; };
const judulLagu = (v) => String(v || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 80);
function kirimLagu(username) { const d = laguOf(username), room = rooms.get(username); d.at = Date.now(); isiVideo(username); if (room) broadcast(room, laguMsg(username)); }
function lanjutLagu(d) { putarLagu(d, d.q.shift() || null); }
function putarLagu(d, x) { d.now = x && { ...x, mulai: Date.now() }; }
// Video untuk template yang bergambar: hasil pencarian YouTube teratas yang boleh ditampilkan di luar YouTube.
const BUTUH_VIDEO = new Set(['video', 'piringan', 'sampul']), videoCache = new Map();
const detik = (v) => String(v || '').split(/[.:]/).reduce((a, x) => a * 60 + (Number(x) || 0), 0);
async function infoVideo(id) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null; // 401 = pemiliknya tidak mengizinkan, 404 = tidak ada
  const j = await r.json(); return { id, judul: txt(j.title, 120), kanal: txt(j.author_name, 60) };
}
async function cariVideo(judul) {
  const k = judul.toLowerCase(); if (videoCache.has(k)) return videoCache.get(k);
  const r = await fetch('https://www.youtube.com/results?hl=id&search_query=' + encodeURIComponent(judul), { headers: { 'user-agent': UA, cookie: 'SOCS=CAI' }, signal: AbortSignal.timeout(12_000) });
  const m = (await r.text()).match(/var ytInitialData = (\{.*?\});<\/script>/s); if (!m) throw new Error('hasil pencarian tidak terbaca');
  const L = [], jalan = (o) => { if (!o || typeof o !== 'object' || L.length >= 8) return; if (o.videoRenderer) L.push({ id: o.videoRenderer.videoId, durasi: detik(o.videoRenderer.lengthText && o.videoRenderer.lengthText.simpleText) }); else for (const x of Object.values(o)) jalan(x); };
  jalan(JSON.parse(m[1]));
  let v = null; // tanpa durasi = siaran langsung; lebih dari 12 menit biasanya kumpulan lagu
  for (const x of L.filter((x) => /^[\w-]{11}$/.test(x.id) && x.durasi > 0 && x.durasi <= 720).slice(0, 5)) { const i = await infoVideo(x.id); if (i) { v = { ...i, durasi: x.durasi }; break; } }
  if (videoCache.size > 300) videoCache.clear(); videoCache.set(k, v); return v;
}
function isiVideo(username) {
  const n = laguOf(username).now, c = cfgOf(username); if (!n || n.video !== undefined || n.cari || !BUTUH_VIDEO.has(new URLSearchParams((c && c.q.song) || '').get('lt'))) return;
  n.cari = true;
  cariVideo(n.judul).catch((e) => { console.warn('cari video:', e.message); return null; }).then((v) => { n.cari = false; if (n.video !== undefined) return; n.video = v; if (laguOf(username).now === n) kirimLagu(username); });
}
const PANGKAT = { viewer: 0, follower: 1, friend: 1, sub: 2, mod: 3, host: 4 };
function cekLagu(username, user, text) {
  const t = String(text).trim(), d = laguOf(username), rank = PANGKAT[user.role] || 0;
  if (rank >= 3 && /^!skip$/i.test(t)) { if (d.now || d.q.length) { lanjutLagu(d); kirimLagu(username); } return; }
  const c = cfgOf(username), p = new URLSearchParams((c && c.q.song) || ''), cmd = (p.get('cmd') || '!play').toLowerCase();
  if (!t.toLowerCase().startsWith(cmd + ' ') || !d.buka) return;
  const judul = judulLagu(t.slice(cmd.length)), sama = (x) => x.judul.toLowerCase() === judul.toLowerCase();
  if (!judul || /https?:|www\./i.test(judul) || d.q.length >= MAKS_LAGU || d.q.some(sama) || (d.now && sama(d.now))) return;
  const siapa = p.get('siapa');
  if ((siapa === 'follower' && rank < 1) || (siapa === 'sub' && rank < 2 && !user.fans)) return;
  const id = user.id || user.name;
  if (rank < 4 && d.q.filter((x) => (x.user.id || x.user.name) === id).length >= num(p.get('per') || 2, 20)) return;
  d.q.push({ id: ++d.no, judul, user, at: Date.now() }); kirimLagu(username);
}
app.post('/api/lagu', localOnly, express.json({ limit: '2kb' }), async (req, res) => {
  const b = req.body || {}, u = cleanUser(b.u), d = laguOf(u); if (!u) return res.status(400).json({ error: 'username kosong' });
  const i = d.q.findIndex((x) => x.id === b.id);
  if (b.aksi === 'cari') { // membuka hasil pencarian YouTube di browser biasa
    if (process.env.EC_APP !== '1') return res.json({ buka: false });
    bukaDiBrowser('https://www.youtube.com/results?search_query=' + encodeURIComponent(judulLagu(b.judul))); return res.json({ buka: true });
  }
  if (b.aksi === 'putar' && i >= 0) putarLagu(d, d.q.splice(i, 1)[0]);
  else if (b.aksi === 'hapus' && i >= 0) d.q.splice(i, 1);
  else if (b.aksi === 'lanjut') lanjutLagu(d);
  else if (b.aksi === 'kosong') { d.now = null; d.q = []; }
  else if (b.aksi === 'video' && d.now) { // ganti video dengan link sendiri, atau sembunyikan
    const n = d.now, m = String(b.link || '').match(/(?:youtu\.be\/|[?&]v=|\/(?:embed|shorts|live)\/)([\w-]{11})(?![\w-])/), v = m && await infoVideo(m[1]).catch(() => null);
    if (b.link && !m) return res.status(400).json({ error: 'Link YouTube tidak dikenal' });
    if (b.link && !v) return res.status(400).json({ error: 'Video ini tidak bisa ditampilkan di luar YouTube. Coba video lain.' });
    n.video = v || null; if (v) n.mulai = Date.now();
  } else if (b.aksi === 'terima') d.buka = b.nilai !== false;
  else if (b.aksi === 'tambah' && judulLagu(b.judul)) d.q.push({ id: ++d.no, judul: judulLagu(b.judul), user: { id: u, name: txt(b.nama, 40) || u, role: 'host', fans: 0, avatar: txt(b.foto, 1000) }, at: Date.now() });
  kirimLagu(u); res.json(laguMsg(u));
});

// ---------- leaderboard tap tap ----------
const boards = new Map(); // username -> { users: Map(id -> {user, n}), at }
function boardOf(username) {
  let b = boards.get(username);
  // live sebelumnya sudah lama lewat: mulai dari nol
  if (b && Date.now() - b.at > 6 * 3600_000) b = null;
  if (!b) { b = { users: new Map(), gifts: [], coins: 0, follows: 0, at: Date.now() }; boards.set(username, b); }
  return b;
}
function boardMsg(username) {
  const top = [...boardOf(username).users.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  return { type: 'board', top: top.map((x) => ({ ...x.user, n: x.n })) };
}
function addTaps(username, user, count) {
  const b = boardOf(username), id = user.id || user.name;
  const row = b.users.get(id) || { n: 0 };
  row.user = user; row.n += count; b.at = Date.now();
  if (b.users.size < 50_000 || b.users.has(id)) b.users.set(id, row);
  const room = rooms.get(username);
  if (room && !room.boardTimer) room.boardTimer = setTimeout(() => { room.boardTimer = null; broadcast(room, boardMsg(username)); }, 800);
  return row.n;
}
app.post('/api/board/reset', localOnly, express.json({ limit: '1kb' }), (req, res) => {
  const u = cleanUser((req.body || {}).u); boardOf(u).users.clear();
  const room = rooms.get(u); if (room) broadcast(room, { type: 'board', top: [], reset: true });
  res.json({ ok: true });
});

// ---------- audio milik pengguna ----------
const SOUND_DIR = path.join(DATA, 'sounds');
const SOUND_RE = /\.(mp3|wav|ogg|m4a|webm)$/i;
const soundName = (v) => { const e = (String(v).match(SOUND_RE) || [])[0]; const n = String(v).replace(SOUND_RE, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60); return e && n ? n + e.toLowerCase() : ''; };
const listSounds = () => { try { return fs.readdirSync(SOUND_DIR).filter((f) => SOUND_RE.test(f)).sort(); } catch { return []; } };
app.use('/sounds', express.static(SOUND_DIR));
app.get('/api/sounds', (_, res) => res.json(listSounds()));
app.put('/api/sounds', localOnly, express.raw({ type: 'audio/*', limit: '10mb' }), (req, res) => {
  const n = soundName(req.query.name);
  if (!n || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'file audio tidak dikenal' });
  fs.mkdirSync(SOUND_DIR, { recursive: true }); fs.writeFileSync(path.join(SOUND_DIR, n), req.body);
  res.json({ name: n });
});
app.delete('/api/sounds', localOnly, (req, res) => {
  const n = soundName(req.query.name); if (n && listSounds().includes(n)) fs.unlinkSync(path.join(SOUND_DIR, n));
  res.json(listSounds());
});

// ---------- ringkasan untuk Beranda dashboard (hanya event asli, simulasi tidak dihitung) ----------
function homeMsg(username) {
  const b = boardOf(username), room = rooms.get(username);
  const on = room ? [...new Set([...room.clients].filter((c) => !c.dash).map((c) => c.kind))] : [];
  return { type: 'home', gifts: b.gifts, coins: b.coins, follows: b.follows, on };
}
function sendHome(username) {
  const room = rooms.get(username);
  if (!room || room.homeTimer) return;
  room.homeTimer = setTimeout(() => {
    room.homeTimer = null; const s = JSON.stringify(homeMsg(username));
    for (const c of room.clients) if (c.dash && c.readyState === 1) c.send(s);
  }, 300);
}

function broadcast(room, msg) {
  const s = JSON.stringify(msg);
  for (const c of room.clients) if (c.readyState === 1) c.send(s);
}

function setStatus(room, status, info) {
  if (room.status !== status && (status === 'live' || room.status === 'live')) pusat.pingSoon();
  room.status = status;
  broadcast(room, { type: 'status', status, info: info || '' });
}

async function connectRoom(username) {
  const room = rooms.get(username);
  if (!room || room.conn) return;
  const conn = new TikTokLiveConnection(username, { processInitialData: false, enableExtendedGiftInfo: true });
  room.conn = conn;
  setStatus(room, 'connecting');

  conn.on(WebcastEvent.CHAT, (d) => {
    const user = userOf(d), text = d.content || d.comment || '';
    broadcast(room, { type: 'chat', user, text }); cekLagu(username, user, text);
  });
  conn.on(WebcastEvent.MEMBER, (d) => broadcast(room, { type: 'join', user: userOf(d) }));
  conn.on(WebcastEvent.FOLLOW, (d) => {
    broadcast(room, { type: 'follow', user: userOf(d) });
    const b = boardOf(username); b.follows++; b.at = Date.now(); sendHome(username);
  });
  const SUBEV = WebcastEvent.SUBSCRIBE || WebcastEvent.SUB_NOTIFY;
  if (SUBEV) conn.on(SUBEV, (d) => broadcast(room, { type: 'sub', user: userOf(d) }));
  conn.on(WebcastEvent.LIKE, (d) => {
    const user = userOf(d), count = Number(d.count) || 1;
    broadcast(room, { type: 'like', user, count, total: addTaps(username, user, count) });
  });
  conn.on(WebcastEvent.ROOM_USER, (d) => {
    room.viewers = { type: 'viewers', now: Number(d.total) || 0, total: Number(d.totalUser) || 0 };
    broadcast(room, room.viewers);
  });
  conn.on(WebcastEvent.SHARE, (d) => broadcast(room, { type: 'share', user: userOf(d) }));
  conn.on(WebcastEvent.GIFT, (d) => {
    const g = d.gift || d.giftDetails || {};
    // gift beruntun (combo) dikirim sekali saat combo selesai
    if (pick(g.type, g.giftType, 0) === 1 && !d.repeatEnd) return;
    const ext = d.extendedGiftInfo || {};
    const ev = {
      type: 'gift', user: userOf(d),
      gift: {
        name: pick(g.name, g.giftName, ext.name, 'Gift'),
        count: Number(d.repeatCount) || 1,
        diamonds: Number(pick(g.diamondCount, ext.diamond_count)) || 1,
        img: pick(img(g.image), img(g.icon), g.giftImage && g.giftImage.giftPictureUrl, ''),
      },
    };
    broadcast(room, ev);
    const b = boardOf(username); b.at = Date.now(); b.coins += ev.gift.diamonds * ev.gift.count;
    b.gifts = [{ user: ev.user, gift: ev.gift, at: Date.now() }, ...b.gifts].slice(0, 6); sendHome(username);
  });
  conn.on(WebcastEvent.STREAM_END, () => { setStatus(room, 'ended'); room.viewers = null; broadcast(room, { type: 'viewers', now: 0, total: 0 }); dropConn(room); scheduleRetry(username); /* live berikutnya terdeteksi sendiri */ });
  conn.on(ControlEvent.DISCONNECTED, () => { if (room.conn === conn) { dropConn(room); scheduleRetry(username); } });
  conn.on(ControlEvent.ERROR, (e) => console.warn(`[${username}] error:`, e && (e.info || e.message || e)));

  try {
    await conn.connect();
    room.retry = 0;
    setStatus(room, 'live');
    console.log(`[${username}] tersambung`);
  } catch (e) {
    const info = String((e && (e.message || e.info)) || e);
    console.warn(`[${username}] gagal tersambung: ${info}`);
    dropConn(room);
    const prof = await getProfile(username).catch(() => null);
    const st = prof && !prof.found ? 'notfound'
      : /offline|not.*live|LIVE has ended|isn't online|status.*4/i.test(info) ? 'offline'
      : /blocked|SIGI_STATE|sign|rate/i.test(info) ? 'blocked' : 'error';
    setStatus(room, st, info.split('\n')[0].slice(0, 140));
    scheduleRetry(username);
  }
}

function dropConn(room) {
  const c = room.conn; room.conn = null;
  if (c) c.disconnect().catch(() => {});
}

function scheduleRetry(username) {
  const room = rooms.get(username);
  if (!room || room.clients.size === 0 || room.retryTimer) return;
  const wait = RETRY_MS[Math.min(room.retry || 0, RETRY_MS.length - 1)];
  room.retry = (room.retry || 0) + 1;
  room.retryTimer = setTimeout(() => { room.retryTimer = null; connectRoom(username); }, wait);
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const username = cleanUser(url.searchParams.get('user'));
  if (!username) { ws.close(1008, 'username kosong'); return; }

  let room = rooms.get(username);
  if (!room) { room = { conn: null, clients: new Set(), status: 'idle', retry: 0 }; rooms.set(username, room); }
  clearTimeout(room.idleTimer);
  ws.dash = url.searchParams.get('dash') === '1'; // dashboard hanya memantau status, bukan overlay
  const kind = url.searchParams.get('k'); ws.kind = Object.hasOwn(KINDS, kind) ? kind : 'chat';
  room.clients.add(ws); sendHome(username);
  if (!ws.dash) ws.send(JSON.stringify({ type: 'cfg', rev: revOf(username, ws.kind) }));
  ws.send(JSON.stringify({ type: 'status', status: room.status }));
  if (room.viewers) ws.send(JSON.stringify(room.viewers));
  ws.send(JSON.stringify(boardMsg(username)));
  if (ws.dash || ws.kind === 'song') ws.send(JSON.stringify(laguMsg(username)));
  if (!room.conn && !room.retryTimer) connectRoom(username);

  ws.on('close', () => {
    room.clients.delete(ws); sendHome(username);
    if (room.clients.size === 0) {
      room.idleTimer = setTimeout(() => {
        if (room.clients.size) return;
        clearTimeout(room.retryTimer); dropConn(room); rooms.delete(username);
        console.log(`[${username}] dilepas (tidak ada overlay)`);
      }, IDLE_MS);
    }
  });
});

app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.type === 'entity.too.large' ? 'file terlalu besar (maksimal 10 MB)' : 'gagal' }));
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} sudah dipakai. Tutup server lain atau jalankan dengan PORT=3001 npm start`);
  else console.error(e);
  process.exit(1);
});
process.on('unhandledRejection', (e) => console.warn('unhandledRejection:', e && (e.message || e)));
// Di aplikasi desktop: ikut mati kalau aplikasinya tertutup, supaya tidak ada proses yang tertinggal.
let menutup = false;
async function tutup() { if (menutup) return; menutup = true; await pusat.tutup(); process.exit(0); }
if (process.env.EC_APP === '1') { process.stdin.resume(); process.stdin.on('end', tutup); process.stdin.on('error', tutup); }
process.on('SIGINT', tutup); process.on('SIGTERM', tutup);
server.listen(PORT, () => console.log(`ElementChat jalan di http://localhost:${PORT}`));
