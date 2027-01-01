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
const KINDS = { chat: 'overlay.html', gift: 'gift.html', follow: 'follow.html', alert: 'alert.html', top: 'leaderboard.html', view: 'viewers.html', song: 'lagu.html', uid: 'uid.html' };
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
      .send(html.replace('<head>', () => `<head><script>window.PARAMS=${js(q)};window.EC_REV=${js(revOf(u, kind))};${wait}navigator.serviceWorker&&navigator.serviceWorker.register('/sw.js').catch(()=>{})</script>`));
  });
}
app.use(express.static(PUB));
// musik: dashboard harus tetap hidup supaya lagunya tidak berhenti waktu jendelanya ditutup
app.get('/health', (_, res) => { const u = followed(''), d = u && lagu.get(u); res.json({ ok: true, app: 'ElementChat', rooms: rooms.size, musik: !!d && (!!d.now || (autoLagu() && overlayLagu(u))) }); });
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
    // role hanya satu (yang tertinggi) untuk bingkai; dua tanda ini boleh menyala bersamaan
    mod: !!idt.isModeratorOfAnchor, sub: !!idt.isSubscriberOfAnchor,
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
  if (!['chat', 'gift', 'follow', 'sub', 'share', 'join', 'like', 'viewers', 'req', 'antre'].includes(m.type)) return res.status(400).json({ error: 'jenis event tidak dikenal' });
  const role = ['viewer', 'follower', 'friend', 'sub', 'mod', 'host'].includes(mu.role) ? mu.role : 'viewer';
  const ev = { type: m.type, user: { sim: true, id: 'sim:' + txt(mu.name, 40), name: txt(mu.name, 40) || 'Penonton', role, fans: Math.min(99, Math.max(0, Number(mu.fans) || 0)), avatar: '' } };
  if (m.type === 'chat') ev.text = txt(m.text, 200);
  if (m.type === 'req') { ev.text = txt(m.text, 120) || 'Judul lagu'; if (/^[\w-]{11}$/.test((m.video || {}).id || '')) ev.video = { id: m.video.id }; }
  if (m.type === 'like') ev.count = num(m.count, 1000);
  if (m.type === 'viewers') { ev.sim = true; ev.now = num(m.now, 10_000_000); ev.total = num(m.total, 100_000_000); }
  if (m.type === 'gift') ev.gift = { name: txt((m.gift || {}).name, 40) || 'Gift', count: num((m.gift || {}).count, 9999), diamonds: num((m.gift || {}).diamonds, 100000), img: '' };
  const room = rooms.get(cleanUser(b.u));
  if (room) broadcast(room, ev);
  res.json({ overlays: room ? [...room.clients].filter((c) => !c.dash && !c.panel).length : 0 });
});

// ---------- simpan & kirim tampilan ke OBS ----------
function simpanCfg() { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(CFG_FILE + '.tmp', JSON.stringify(configs)); fs.renameSync(CFG_FILE + '.tmp', CFG_FILE); }
app.get('/api/config', localOnly, (req, res) => res.json({ ...cfgOf(cleanUser(req.query.u)), active: followed(''), v: 2 }));
app.post('/api/config', localOnly, express.json({ limit: '32kb' }), (req, res) => {
  const b = req.body || {}, u = cleanUser(b.u); if (!u) return res.status(400).json({ error: 'username kosong' });
  const q = {}; for (const k of ['chat', 'alert', 'top', 'view', 'song', 'uid']) q[k] = txt((b.q || {})[k], 4000);
  configs[ACTIVE] = u; pusat.pingSoon();
  configs[u] = { q, state: b.state && typeof b.state === 'object' ? b.state : null };
  simpanCfg();
  let n = 0;
  for (const room of rooms.values()) for (const c of room.clients) if (!c.dash && !c.panel && c.readyState === 1) { n++; c.send(JSON.stringify({ type: 'cfg', rev: revOf(u, c.kind) })); }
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
// Putar otomatis: lagu mulai sendiri begitu ada request, dan lanjut sendiri begitu selesai. Yang membunyikan dashboard.
const laguCfg = () => ({ auto: true, maks: 12, larang: [], playlist: [], acak: false, ...configs['@lagu'] });
const aturLagu = (x) => { configs['@lagu'] = { ...laguCfg(), ...x }; simpanCfg(); };
const autoLagu = () => laguCfg().auto !== false;
const overlayLagu = (username) => { const r = rooms.get(username); return !!r && [...r.clients].some((c) => !c.dash && c.kind === 'song'); };
const laguMsg = (username) => { const d = laguOf(username); return { type: 'lagu', now: d.now, q: d.q, buka: d.buka, auto: autoLagu(), overlay: overlayLagu(username) }; };
// daftar panjang hanya untuk dashboard
const laguDash = (username) => { const d = laguOf(username), { maks, larang, playlist, acak } = laguCfg(); return { ...laguMsg(username), maks, larang, tolak: d.tolak || [], playlist, acak, pl: !!d.pl }; };
const bisaMain = (x) => !x.cari && !!x.video;
// request penonton hanya diputar otomatis kalau overlay-nya terpasang, supaya tidak ada lagu tiba-tiba di stream yang tidak memakainya
function mulaiOtomatis(username) {
  const d = laguOf(username); if (d.now) return;
  const on = overlayLagu(username), i = d.q.findIndex((x) => bisaMain(x) && (on || x.user.role === 'host'));
  if (i >= 0 && autoLagu()) return putarLagu(d, d.q.splice(i, 1)[0]);
  if (d.pl) dariPlaylist(d);
}
// Playlist streamer mengisi waktu tidak ada request. Harus dimulai sendiri tiap live, supaya tidak tiba-tiba berbunyi waktu aplikasi menyala.
function dariPlaylist(d, id) {
  const { playlist: L, acak } = laguCfg(), k = L.findIndex((x) => x.id === d.plId); let j = L.findIndex((x) => x.id === id);
  if (!L.length) { d.pl = false; return; }
  if (j < 0) j = acak && L.length > 1 ? (Math.max(k, 0) + 1 + Math.floor(Math.random() * (L.length - 1))) % L.length : (k + 1) % L.length;
  d.plId = L[j].id; putarLagu(d, { id: ++d.no, judul: L[j].judul, ketik: L[j].judul, video: L[j], user: { fans: 0, role: 'host', name: 'Playlist', ...d.host }, pl: true, at: Date.now() });
}
const judulLagu = (v) => String(v || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 80);
function kirimLagu(username) { const d = laguOf(username), room = rooms.get(username); d.at = Date.now(); mulaiOtomatis(username); if (!room) return;
  const m = laguDash(username), s = JSON.stringify(m), o = JSON.stringify(laguMsg(username)), main = [...room.clients].find((c) => c.dash && c.readyState === 1); // satu dashboard saja yang bersuara
  for (const c of room.clients) if (c.readyState === 1 && (c.dash || c.kind === 'song')) c.send(c === main ? JSON.stringify({ ...m, main: true }) : c.dash ? s : o);
}
function lanjutLagu(d) { const i = d.q.findIndex(bisaMain); putarLagu(d, i >= 0 ? d.q.splice(i, 1)[0] : d.pl ? null : d.q.shift() || null); }
function putarLagu(d, x) { if (x) { x.mulai = Date.now(); x.jeda = null; } d.now = x; }
// Yang diketik penonton dicocokkan ke YouTube: judul lengkap dan gambarnya dipakai di overlay.
// Diambil hasil teratas yang boleh ditampilkan di luar YouTube.
const videoCache = new Map();
const idYouTube = (v) => (String(v || '').match(/(?:youtu\.be\/|[?&]v=|\/(?:embed|shorts|live)\/)([\w-]{11})(?![\w-])/) || [])[1];
const detik = (v) => String(v || '').split(/[.:]/).reduce((a, x) => a * 60 + (Number(x) || 0), 0);
// internet yang tersendat sebentar jangan dianggap "tidak ketemu"
async function ambil(url, opsi) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { ...opsi, signal: AbortSignal.timeout(10_000) }); if (r.status < 500 && r.status !== 429) return r; throw new Error('YouTube ' + r.status); }
    catch (e) { if (i >= 3) throw e; await new Promise((ok) => setTimeout(ok, 500 * 2 ** i)); }
  }
}
async function infoVideo(id) {
  const r = await ambil(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`);
  if (!r.ok) return null; // 401 = pemiliknya tidak mengizinkan, 404 = tidak ada
  const j = await r.json(); return { id, judul: txt(j.title, 120), kanal: txt(j.author_name, 60) };
}
// Hasil YouTube harus nyambung dengan yang diketik. Salah ketik sedikit tetap dianggap cocok.
const kataKata = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
function mirip(a, b) {
  if (a === b) return true; const n = Math.min(a.length, b.length), batas = n >= 7 ? 2 : n >= 4 ? 1 : 0; if (!batas || Math.abs(a.length - b.length) > batas) return false;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; }
  return p[b.length] <= batas;
}
function cocok(ketik, v) {
  if (/[^\p{Script=Latin}\P{L}]{2}/u.test(v.judul.replace(/#\S+/g, ''))) return true; // judul Jepang, Mandarin, dll. tidak bisa dibandingkan dengan ketikan latin
  const A = kataKata(ketik), B = kataKata(v.judul + ' ' + v.kanal), rapat = B.join('');
  return A.filter((a) => B.some((b) => mirip(a, b)) || (a.length >= 5 && rapat.includes(a))).length >= Math.max(1, A.length / 3);
}
const teks = (o) => (o && (o.simpleText || o.content || (o.runs || []).map((x) => x.text).join(''))) || '';
function dariLockup(k) { const md = (k.metadata || {}).lockupMetadataViewModel || {}, d = JSON.stringify(k.contentImage || '').match(/"text":"(\d+(?:[.:]\d\d)+)"/); return { id: k.contentId, judul: teks(md.title), kanal: (JSON.stringify(md.metadata || '').match(/"content":"([^"]+)"/) || [])[1] || '', durasi: detik(d && d[1]) }; }
async function hasilYouTube(q) {
  let m = null;
  for (let i = 0; i < 3 && !m; i++) { // kadang halamannya datang terpotong
    if (i) await new Promise((ok) => setTimeout(ok, 800 * i));
    const r = await ambil('https://www.youtube.com/results?hl=id&search_query=' + encodeURIComponent(q), { headers: { 'user-agent': UA, cookie: 'SOCS=CAI' } });
    m = (await r.text()).match(/var ytInitialData = (\{.*?\});<\/script>/s);
  }
  if (!m) throw new Error('hasil pencarian tidak terbaca');
  const L = [], jalan = (o) => {
    if (!o || typeof o !== 'object' || L.length >= 20) return;
    const v = o.videoRenderer, k = o.lockupViewModel; // YouTube memakai dua bentuk data
    if (v) return L.push({ id: v.videoId, judul: teks(v.title), kanal: teks(v.ownerText || v.longBylineText), durasi: detik(teks(v.lengthText)) });
    if (k) { if (/VIDEO$/.test(k.contentType || '')) L.push(dariLockup(k)); return; }
    for (const x of Object.values(o)) jalan(x);
  };
  jalan(JSON.parse(m[1]));
  // tanpa durasi = siaran langsung
  return L.filter((x) => /^[\w-]{11}$/.test(x.id) && x.durasi > 0);
}
// isi playlist YouTube (maksimal 100 lagu pertama)
async function isiPlaylist(list) {
  const r = await ambil('https://www.youtube.com/playlist?hl=id&list=' + encodeURIComponent(list), { headers: { 'user-agent': UA, cookie: 'SOCS=CAI' } });
  const m = (await r.text()).match(/var ytInitialData = (\{.*?\});<\/script>/s); if (!m) return [];
  const L = [], jalan = (o) => {
    if (!o || typeof o !== 'object') return; const v = o.playlistVideoRenderer, k = o.lockupViewModel;
    if (v) { if (v.isPlayable !== false) L.push({ id: v.videoId, judul: teks(v.title), kanal: teks(v.shortBylineText), durasi: detik(teks(v.lengthText)) }); return; }
    if (k) { if (/VIDEO$/.test(k.contentType || '')) L.push(dariLockup(k)); return; }
    for (const x of Object.values(o)) jalan(x);
  };
  jalan(JSON.parse(m[1]));
  return L.filter((x) => /^[\w-]{11}$/.test(x.id) && x.judul && x.durasi > 0);
}
async function cariVideo(judul, bebas) { // bebas = ditambah streamer sendiri, batas durasi hanya jadi pilihan pertama
  const link = idYouTube(judul); if (link) return infoVideo(link);
  const k = judul.toLowerCase(), batas = (bebas ? Math.max(12, laguCfg().maks) : laguCfg().maks) * 60; let lama = false;
  if (videoCache.has(k) && videoCache.get(k).durasi <= batas) return videoCache.get(k);
  // banyak video resmi tidak boleh diputar di luar YouTube, jadi versi liriknya ikut dicoba
  for (const q of [judul, judul + ' lirik']) {
    const semua = (await hasilYouTube(q)).filter((x) => cocok(judul, x)), pas = semua.filter((x) => x.durasi <= batas), L = (pas.length || !bebas ? pas : semua).slice(0, 10);
    if (semua.length && !L.length) lama = true;
    for (let i = 0; i < L.length; i++) {
      const v = await infoVideo(L[i].id); if (!v) continue;
      const jadi = { ...v, durasi: L[i].durasi, lain: L.slice(i + 1, i + 5).map(({ id, judul: j, kanal, durasi }) => ({ id, judul: txt(j, 120), kanal: txt(kanal, 60), durasi })) };
      if (videoCache.size > 300) videoCache.clear(); videoCache.set(k, jadi); return jadi; // yang tidak ketemu tidak diingat, supaya bisa dicoba lagi
    }
  }
  return lama ? { tolak: 'durasi' } : null;
}
// Lagu terlarang: cocok kalau videonya sama, atau semua kata di daftar ada di judul, nama kanal, atau ketikannya.
const intiJudul = (s) => kataKata(String(s).replace(/[([{][^)\]}]*[)\]}]/g, ' ')).filter((k) => !/^(official|video|music|musik|lyrics?|lirik|audio|mv|hd|4k|ft|feat)$/.test(k));
function dilarang(v, ketik) {
  const B = new Set(kataKata([v && v.judul, v && v.kanal, ketik].filter(Boolean).join(' ')));
  return laguCfg().larang.some((e) => (e.id && v && e.id === v.id) || (intiJudul(e.teks).length > 0 && intiJudul(e.teks).every((k) => B.has(k))));
}
function tolakLagu(username, x, alasan) {
  const d = laguOf(username); d.q = d.q.filter((y) => y !== x); if (d.now === x) d.now = null;
  d.tolak = [{ judul: x.judul, user: x.user.name, alasan, at: Date.now() }, ...(d.tolak || [])].slice(0, 20); kirimLagu(username);
}
let sedangCari = 0; const antreCari = [];
async function bergiliran(f) { // paling banyak 3 pencarian sekaligus
  if (sedangCari >= 3) await new Promise((ok) => antreCari.push(ok));
  sedangCari++; try { return await f(); } finally { sedangCari--; const n = antreCari.shift(); if (n) n(); }
}
// Selama "cari", overlay belum menampilkan lagunya. Kalau tidak ketemu, dipakai teks yang diketik.
function tambahLagu(username, judul, user) {
  const d = laguOf(username), x = { id: ++d.no, judul, ketik: judul, user, at: Date.now(), cari: true };
  d.q.push(x); cariUntuk(username, x);
}
function cariUntuk(username, x) {
  const d = laguOf(username), { user } = x; x.cari = true; x.gagal = false; x.video = undefined; kirimLagu(username);
  bergiliran(() => (d.now === x || d.q.includes(x) ? cariVideo(x.ketik, user.role === 'host') : null)).catch((e) => { console.warn('cari video:', e.message); x.gagal = true; return null; }).then((v) => {
    if (x.gagal && !x.ulang) { x.ulang = true; setTimeout(() => { if ((d.now === x || d.q.includes(x)) && !x.video && !x.cari) cariUntuk(username, x); }, 15_000); }
    x.cari = false; if (d.now !== x && !d.q.includes(x)) return;
    if (v && v.tolak) return tolakLagu(username, x, v.tolak);
    if (x.video === undefined) { x.video = v; if (v) x.judul = v.judul; }
    if (user.role !== 'host' && dilarang(x.video, x.ketik)) return tolakLagu(username, x, 'dilarang');
    // judulnya beda tulisan tapi lagunya sama: yang belakangan dibuang
    if (v) { const sama = [d.now, ...d.q].filter((y) => y && y.video && y.video.id === v.id), awal = Math.min(...sama.map((y) => y.id)); d.q = d.q.filter((y) => !sama.includes(y) || y.id === awal || y.user.role === 'host'); }
    kirimLagu(username);
  });
}
const PANGKAT = { viewer: 0, follower: 1, friend: 1, sub: 2, mod: 3, host: 4 };
function cekLagu(username, user, text) {
  const t = String(text).trim(), d = laguOf(username), rank = PANGKAT[user.role] || 0;
  if (rank >= 3 && /^!skip$/i.test(t)) { if (d.now || d.q.length) { lanjutLagu(d); kirimLagu(username); } return; }
  const c = cfgOf(username), p = new URLSearchParams((c && c.q.song) || ''), cmd = (p.get('cmd') || '!play').toLowerCase();
  if (!t.toLowerCase().startsWith(cmd + ' ') || !d.buka) return;
  const judul = judulLagu(t.slice(cmd.length)), sama = (x) => [x.judul, x.ketik].some((y) => y.toLowerCase() === judul.toLowerCase());
  if (!judul || /https?:|www\./i.test(judul) || d.q.length >= MAKS_LAGU || d.q.some(sama) || (d.now && sama(d.now))) return;
  const siapa = p.get('siapa');
  if ((siapa === 'follower' && rank < 1) || (siapa === 'sub' && rank < 2 && !user.fans)) return;
  const id = user.id || user.name;
  if (rank < 4 && d.q.filter((x) => (x.user.id || x.user.name) === id).length >= num(p.get('per') || 2, 20)) return;
  tambahLagu(username, judul, user);
}
app.post('/api/lagu', localOnly, express.json({ limit: '2kb' }), async (req, res) => {
  const b = req.body || {}, u = cleanUser(b.u), d = laguOf(u); if (!u) return res.status(400).json({ error: 'username kosong' });
  const i = d.q.findIndex((x) => x.id === b.id);
  if (b.aksi === 'cek') { const v = await cariVideo(judulLagu(b.judul)).catch(() => null); return res.json({ video: v && !v.tolak ? v : null }); } // untuk simulasi
  if (b.aksi === 'posisi') { // dashboard melapor posisi lagu, supaya video di overlay ikut pas
    const n = d.now, s = Math.max(0, Number(b.detik) || 0); if (!n || n.id !== b.id) return res.json({});
    d.plGagal = 0;
    const mulai = Date.now() - s * 1000, jeda = b.jeda ? s : null, beda = Math.abs(mulai - n.mulai) > 1200 || (jeda === null) !== (n.jeda == null);
    if (beda) { n.mulai = mulai; n.jeda = jeda; kirimLagu(u); } return res.json({});
  }
  if (b.aksi === 'putar' && i >= 0) putarLagu(d, d.q.splice(i, 1)[0]);
  else if (b.aksi === 'hapus' && i >= 0) d.q.splice(i, 1);
  else if (b.aksi === 'lanjut') lanjutLagu(d);
  else if (b.aksi === 'ulang') { const x = d.now && d.now.id === b.id ? d.now : d.q[i]; if (x && !x.cari && !x.video) cariUntuk(u, x); return res.json({}); }
  else if (b.aksi === 'gagal') { // ditolak pemutar YouTube: coba hasil pencarian berikutnya
    const n = d.now; if (!n || n.id !== b.id) return res.json({}); const lain = ((n.video && n.video.lain) || []).filter((x) => n.user.role === 'host' || !dilarang(x)), v = lain.shift();
    if (v) { n.video = { ...v, lain }; n.judul = v.judul; n.mulai = Date.now(); n.jeda = null; } else { if (n.pl && ++d.plGagal >= Math.min(10, laguCfg().playlist.length)) d.pl = false; tolakLagu(u, n, 'embed'); return res.json({}); } // semuanya gagal: jangan berputar terus
  } else if (b.aksi === 'selesai') { if (!d.now || d.now.id !== b.id) return res.json({}); d.now = null; }
  else if (b.aksi === 'auto') aturLagu({ auto: b.nilai !== false });
  else if (b.aksi === 'maks') aturLagu({ maks: Math.min(60, Math.max(1, Math.floor(Number(b.nilai)) || 12)) });
  else if (b.aksi === 'plTambah') { // judul, link video, link playlist, atau tanpa teks = lagu yang sedang diputar
    const T = txt(b.teks, 300).trim(), list = (T.match(/[?&]list=([\w-]{10,})/) || [])[1]; let L = [];
    try { if (!T) L = d.now && d.now.video ? [d.now.video] : []; else if (list && !/^RD/.test(list)) L = await isiPlaylist(list); if (!L.length && T && (idYouTube(T) || !/^https?:|list=/i.test(T))) { const v = await cariVideo(idYouTube(T) ? T : judulLagu(T), true); if (v && v.id) L = [v]; } } catch (e) { console.warn('playlist:', e.message); return res.status(400).json({ error: 'YouTube tidak bisa dibuka. Cek internetmu, lalu coba lagi' }); }
    if (!L.length) return res.status(400).json({ error: list ? 'Playlist tidak terbaca. Pastikan tidak privat' : 'Lagunya tidak ketemu di YouTube' });
    const P = laguCfg().playlist, ada = new Set(P.map((x) => x.id)), baru = L.filter((x) => !ada.has(x.id) && ada.add(x.id)).slice(0, 300 - P.length);
    if (!baru.length) return res.status(400).json({ error: P.length >= 300 ? 'Playlist penuh, maksimal 300 lagu' : 'Lagu itu sudah ada di playlist' });
    aturLagu({ playlist: [...P, ...baru.map(({ id, judul, kanal, durasi, lain }) => ({ id, judul: txt(judul, 120), kanal: txt(kanal, 60), durasi: durasi || 0, ...(lain && lain.length ? { lain } : {}) }))] });
    kirimLagu(u); return res.json({ jumlah: baru.length });
  } else if (b.aksi === 'plHapus') aturLagu({ playlist: laguCfg().playlist.filter((x) => x.id !== b.v) });
  else if (b.aksi === 'plKosong') { aturLagu({ playlist: [] }); d.pl = false; }
  else if (b.aksi === 'plAcak') aturLagu({ acak: !!b.nilai });
  else if (b.aksi === 'plHenti') { d.pl = false; if (d.now && d.now.pl) d.now = null; }
  else if (b.aksi === 'plMulai' && laguCfg().playlist.length) { d.pl = true; d.plGagal = 0; d.host = { id: u, name: txt(b.nama, 40) || u, avatar: txt(b.foto, 1000) }; if (b.v) dariPlaylist(d, b.v); }
  else if (b.aksi === 'larang') { // tanpa teks = lagu di antrean yang dipilih, atau yang sedang diputar
    const n = b.teks ? null : i >= 0 ? d.q[i] : d.now, link = idYouTube(b.teks), v = link ? await infoVideo(link).catch(() => null) : n && n.video, teks = txt((v && v.judul) || judulLagu(b.teks) || (n && n.judul), 120);
    if (!teks || !intiJudul(teks).length) return res.status(400).json({ error: 'Isi judul, penyanyi, atau link lagunya' });
    if (!laguCfg().larang.some((e) => e.teks === teks)) aturLagu({ larang: [{ teks, id: (v && v.id) || '' }, ...laguCfg().larang].slice(0, 200) });
    d.q = d.q.filter((x) => !dilarang(x.video, x.ketik)); if (n && n.video) aturLagu({ playlist: laguCfg().playlist.filter((x) => x.id !== n.video.id) });
    if (d.now && (n === d.now || (!d.now.pl && dilarang(d.now.video, d.now.ketik)))) { d.now = null; if (d.q.length) lanjutLagu(d); }
  } else if (b.aksi === 'bolehkan') aturLagu({ larang: laguCfg().larang.filter((e) => e.teks !== b.teks) });
  else if (b.aksi === 'kosong') { if (!(d.now && d.now.pl)) d.now = null; d.q = []; }
  else if (b.aksi === 'video' && d.now) { // ganti video dengan link sendiri
    const n = d.now, m = idYouTube(b.link), v = m && await infoVideo(m).catch(() => null);
    if (!m) return res.status(400).json({ error: 'Link YouTube tidak dikenal' });
    if (!v) return res.status(400).json({ error: 'Video ini tidak bisa ditampilkan di luar YouTube. Coba video lain.' });
    n.video = v; n.judul = v.judul; n.mulai = Date.now(); n.jeda = null; n.sembunyi = false;
  } else if (b.aksi === 'gambar') { if (d.now) d.now.sembunyi = b.nilai === false; // hanya gambar di overlay, suaranya tetap
  } else if (b.aksi === 'terima') d.buka = b.nilai !== false;
  else if (b.aksi === 'tambah' && judulLagu(b.judul)) tambahLagu(u, judulLagu(b.judul), { id: u, name: txt(b.nama, 40) || u, role: 'host', fans: 0, avatar: txt(b.foto, 1000) });
  kirimLagu(u); res.json(laguDash(u));
});

// ---------- UID dari chat, untuk review akun ----------
// GI & HSR 9 angka, UID Asia baru dan ZZZ 10 angka berawalan 1. Boleh dipisah spasi atau strip.
const UID_FILE = path.join(DATA, 'uid.json'), UID_RE = /(?<![\d.,+])(?:1(?:[ -]?\d){9}|[1-9](?:[ -]?\d){8})(?![\d]|[.,]\d| ?(?:rb|ribu|jt|juta|k)\b)/gi;
let uids = {}, uidT; try { uids = JSON.parse(fs.readFileSync(UID_FILE, 'utf8')) || {}; } catch { /* belum ada */ }
function uidOf(username) {
  let d = Object.hasOwn(uids, username) ? uids[username] : null;
  if (!d || Date.now() - d.at > 12 * 3600_000) d = uids[username] = { no: 0, L: [], at: Date.now() }; // sisa live kemarin
  return d;
}
const uidCfg = () => ({ buka: true, per: 2, ...configs['@uid'] });
const uidMsg = (username) => ({ type: 'uid', L: uidOf(username).L, ...uidCfg() });
const serverUid = (u) => (u.length === 10 ? (/^18/.test(u) ? 'Asia' : 'ZZZ') : { 6: 'America', 7: 'Europe', 8: 'Asia', 9: 'TW, HK, MO' }[u[0]] || 'China');
// Untuk overlay yang dilihat penonton.
function antreMsg(username) {
  const L = uidOf(username).L;
  const x = ({ id, uid, user }) => ({ id, uid, server: serverUid(uid), user: { name: user.name, avatar: user.avatar, role: user.role, fans: user.fans } });
  const now = L.find((y) => y.status === 'salin'); return { type: 'antre', now: now ? x(now) : null, q: L.filter((y) => !y.status).map(x), buka: uidCfg().buka };
}
function kirimUid(username) {
  const room = rooms.get(username), s = JSON.stringify(uidMsg(username)); uidOf(username).at = Date.now();
  const a = JSON.stringify(antreMsg(username));
  if (room) for (const c of room.clients) if (c.readyState === 1) { if (c.dash) c.send(s); if (c.dash || c.kind === 'uid') c.send(a); }
  clearTimeout(uidT); uidT = setTimeout(() => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(UID_FILE, JSON.stringify(uids)); } catch (e) { console.warn('uid tidak tersimpan:', e.message); } }, 1000);
}
function cekUid(username, user, text, sendiri) {
  const c = uidCfg(), d = uidOf(username), siapa = user.id || user.name; if (!sendiri && (!c.buka || user.role === 'host')) return 0;
  let n = 0;
  for (const m of String(text).match(UID_RE) || []) {
    const uid = m.replace(/\D/g, ''), ada = d.L.find((x) => x.uid === uid);
    if (ada) { if (ada.status === 'selesai') { ada.status = ''; ada.at = Date.now(); d.L = [...d.L.filter((x) => x !== ada), ada]; n++; } continue; } // dikirim lagi setelah selesai: masuk antrean lagi
    if (!sendiri && c.per > 0 && d.L.filter((x) => (x.user.id || x.user.name) === siapa).length >= c.per) continue;
    if (d.L.length >= 300) d.L.shift();
    d.L.push({ id: ++d.no, uid, user, teks: txt(text, 120), at: Date.now(), status: '' }); n++;
  }
  if (n) kirimUid(username); return n;
}
app.post('/api/uid', localOnly, express.json({ limit: '2kb' }), (req, res) => {
  const b = req.body || {}, u = cleanUser(b.u); if (!u) return res.status(400).json({ error: 'username kosong' });
  const d = uidOf(u), x = d.L.find((y) => y.id === b.id);
  if (b.aksi === 'status' && x) {
    if (b.nilai === 'salin') for (const y of d.L) if (y !== x && y.status === 'salin') y.status = 'selesai'; // menyalin yang berikutnya = yang tadi sudah selesai
    x.status = ['', 'salin', 'selesai'].includes(b.nilai) ? b.nilai : '';
  }
  else if (b.aksi === 'hapus') d.L = d.L.filter((y) => y !== x);
  else if (b.aksi === 'bersih') d.L = d.L.filter((y) => y.status !== 'selesai');
  else if (b.aksi === 'kosong') d.L = [];
  else if (b.aksi === 'atur') { configs['@uid'] = { buka: b.buka !== false, per: Math.min(20, Math.max(0, Math.floor(Number(b.per)) || 0)) }; simpanCfg(); }
  else if (b.aksi === 'tambah' && !cekUid(u, { id: '', name: txt(b.nama, 40) || u, role: 'host', fans: 0, avatar: '' }, txt(b.uid, 60), true)) return res.status(400).json({ error: 'UID harus 9 atau 10 angka, dan belum ada di daftar' });
  kirimUid(u); res.json({ ok: true });
});

// ---------- lama live ----------
// Tiap live dicatat dari jam mulai yang diberikan TikTok, jadi tetap benar walau aplikasinya dibuka belakangan.
const JAM_FILE = path.join(DATA, 'jam.json');
let jam = {}; try { jam = JSON.parse(fs.readFileSync(JAM_FILE, 'utf8')) || {}; } catch { /* belum ada */ }
function catatJam(username, room) {
  if (!room.mulai || room.status !== 'live') return;
  const j = jam[username] = (Object.hasOwn(jam, username) && jam[username]) || {}; j[room.roomId] = [room.mulai, Date.now()];
  const k = Object.keys(j); if (k.length > 1000) delete j[k.sort((a, b) => j[a][0] - j[b][0])[0]];
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(JAM_FILE + '.tmp', JSON.stringify(jam)); fs.renameSync(JAM_FILE + '.tmp', JAM_FILE); } catch (e) { console.warn('jam live tidak tersimpan:', e.message); }
}
// total di luar live yang sedang jalan; yang sedang jalan dihitung dashboard supaya detiknya bergerak
function totalJam(username, room) {
  const j = (Object.hasOwn(jam, username) && jam[username]) || {}, t = new Date(), awal = new Date(t.getFullYear(), t.getMonth(), 1).getTime(), kini = room && room.status === 'live' ? room.roomId : ''; let bulan = 0, semua = 0;
  for (const [id, [a, b]] of Object.entries(j)) if (id !== kini) { semua += b - a; bulan += Math.max(0, b - Math.max(a, awal)); }
  return { bulan, semua, awal };
}
setInterval(() => { for (const [u, room] of rooms) catatJam(u, room); }, 60_000).unref();

// ---------- leaderboard tap tap ----------
const boards = new Map(); // username -> { users: Map(id -> {user, n}), at }
function boardOf(username) {
  let b = boards.get(username);
  // live sebelumnya sudah lama lewat: mulai dari nol
  if (b && Date.now() - b.at > 6 * 3600_000) b = null;
  if (!b) { b = { users: new Map(), gifts: [], coins: 0, follows: 0, likes: 0, at: Date.now() }; boards.set(username, b); }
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
  return { type: 'home', gifts: b.gifts, coins: b.coins, follows: b.follows, likes: b.likes || 0, on, mulai: room && room.status === 'live' ? room.mulai : 0, jam: totalJam(username, room) };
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
  // chat terakhir disimpan supaya live chat tidak kosong waktu dipindah atau dibuka ulang
  if (['chat', 'gift', 'follow', 'share', 'sub'].includes(msg.type)) { room.riwayat = [...(room.riwayat || []), msg].slice(-80); }
  const s = JSON.stringify(msg);
  for (const c of room.clients) if (c.readyState === 1) c.send(s);
}

function setStatus(room, status, info) {
  if (room.status !== status && (status === 'live' || room.status === 'live')) pusat.pingSoon();
  room.status = status;
  broadcast(room, { type: 'status', status, info: info || '' });
}

// Setelah live selesai, TikTok masih mengizinkan tersambung ke ruang lamanya, jadi "tersambung" belum tentu live.
// Status 2 = sedang live, 4 = selesai. null = TikTok tidak menjawab dengan jelas.
async function cekLive(username) {
  try {
    const r = await fetch(`https://www.tiktok.com/api-live/user/room/?aid=1988&sourceType=54&uniqueId=${username}`, { headers: { 'user-agent': UA, referer: 'https://www.tiktok.com/' }, signal: AbortSignal.timeout(10_000) });
    const d = (await r.json()).data || {}, l = d.liveRoom || {}, st = l.status || (d.user || {}).status;
    return st ? { live: st === 2, room: String((d.user || {}).roomId || ''), mulai: Number(l.startTime) * 1000 || 0 } : null;
  } catch { return null; }
}
const jamRuang = (id) => { try { return Number(BigInt(id) >> 32n) * 1000; } catch { return 0; } }; // nomor ruang menyimpan jam dibuatnya
// sampai 0.9.15, ruang lama ikut tercatat sebagai live baru; catatan yang jamnya tidak cocok dibuang
for (const j of Object.values(jam)) for (const [id, [a]] of Object.entries(j)) if (Math.abs(a - jamRuang(id)) > 15 * 60_000) delete j[id];
function liveSelesai(username, room) {
  catatJam(username, room); room.mulai = 0; room.viewers = null; setStatus(room, 'ended'); sendHome(username);
  broadcast(room, { type: 'viewers', now: 0, total: 0 }); dropConn(room); scheduleRetry(username);
}
// siaran yang putus tanpa pemberitahuan: kalau lama tidak ada kabar, tanyakan lagi
setInterval(async () => {
  for (const [u, room] of rooms) {
    if (room.status !== 'live' || Date.now() - (room.kabar || 0) < 60_000) continue;
    const c = room.conn, k = await cekLive(u); room.kabar = Date.now();
    if (k && !k.live && room.status === 'live' && room.conn === c) liveSelesai(u, room);
  }
}, 30_000).unref();

async function connectRoom(username) {
  const room = rooms.get(username);
  if (!room || room.conn || room.cek) return;
  room.cek = true; if (room.status !== 'offline') setStatus(room, 'connecting');
  const kini = await cekLive(username); room.cek = false;
  if (room.conn || rooms.get(username) !== room) return;
  if (kini && !kini.live) { room.mulai = 0; if (room.status !== 'offline') { setStatus(room, 'offline'); sendHome(username); } scheduleRetry(username); return; }
  const conn = new TikTokLiveConnection(username, { processInitialData: false, enableExtendedGiftInfo: true });
  room.conn = conn;
  setStatus(room, 'connecting');

  conn.on(WebcastEvent.CHAT, (d) => {
    const user = userOf(d), text = d.content || d.comment || '';
    broadcast(room, { type: 'chat', user, text }); cekLagu(username, user, text); cekUid(username, user, text);
  });
  conn.on(WebcastEvent.MEMBER, (d) => broadcast(room, { type: 'join', user: userOf(d) }));
  conn.on(WebcastEvent.FOLLOW, (d) => {
    broadcast(room, { type: 'follow', user: userOf(d) });
    const b = boardOf(username); b.follows++; b.at = Date.now(); sendHome(username);
  });
  const SUBEV = WebcastEvent.SUBSCRIBE || WebcastEvent.SUB_NOTIFY;
  if (SUBEV) conn.on(SUBEV, (d) => broadcast(room, { type: 'sub', user: userOf(d) }));
  conn.on(WebcastEvent.LIKE, (d) => {
    const user = userOf(d), count = Number(d.count) || 1, b = boardOf(username);
    b.likes = Math.max((b.likes || 0) + count, Number(d.total) || 0); sendHome(username);
    broadcast(room, { type: 'like', user, count, total: addTaps(username, user, count) });
  });
  conn.on(WebcastEvent.ROOM_USER, (d) => {
    room.kabar = Date.now();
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
  conn.on(WebcastEvent.STREAM_END, () => { if (room.conn === conn) liveSelesai(username, room); /* live berikutnya terdeteksi sendiri */ });
  conn.on(ControlEvent.DISCONNECTED, () => { if (room.conn === conn) { dropConn(room); scheduleRetry(username); } });
  conn.on(ControlEvent.ERROR, (e) => console.warn(`[${username}] error:`, e && (e.info || e.message || e)));

  try {
    await conn.connect();
    const info = (conn.roomInfo && conn.roomInfo.data) || {}, id = String(conn.roomId || info.id_str || Date.now()), b = boardOf(username);
    if (!kini && info.status !== 2) throw new Error('belum pasti live: ' + (info.status || 'TikTok tidak memberi status'));
    const mulai = Number(info.create_time) * 1000 || (kini && kini.mulai) || jamRuang(id); room.retry = 0; room.kabar = Date.now(); room.roomId = id; room.mulai = mulai > 0 && mulai <= Date.now() ? mulai : Date.now();
    if (b.roomId !== id) { b.roomId = id; b.likes = 0; } // total like dihitung per live
    setStatus(room, 'live'); catatJam(username, room); sendHome(username);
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
  ws.panel = kind === 'panel'; // jendela chat mengambang milik streamer, bukan overlay
  room.clients.add(ws); sendHome(username);
  if (!ws.dash && !ws.panel) ws.send(JSON.stringify({ type: 'cfg', rev: revOf(username, ws.kind) }));
  ws.send(JSON.stringify({ type: 'status', status: room.status }));
  if (room.viewers) ws.send(JSON.stringify(room.viewers));
  if (ws.panel) ws.send(JSON.stringify({ type: 'riwayat', L: room.riwayat || [] }));
  ws.send(JSON.stringify(boardMsg(username)));
  if (ws.dash || ws.kind === 'song') kirimLagu(username);
  if (ws.dash) ws.send(JSON.stringify(uidMsg(username)));
  if (ws.dash || ws.kind === 'uid') ws.send(JSON.stringify(antreMsg(username)));
  if (!room.conn && !room.retryTimer) connectRoom(username);

  ws.on('close', () => {
    room.clients.delete(ws); sendHome(username); if (ws.dash || ws.kind === 'song') kirimLagu(username);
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
