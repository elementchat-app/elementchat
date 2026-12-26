// Menu Streamer: mengirim sinyal ke server pusat dan mengambil daftar yang sedang live.
// Tanpa izin user, yang terkirim hanya "satu aplikasi menyala" (nomor acak, tanpa nama).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const URL_PUSAT = (process.env.EC_PUSAT || require('./pusat.json').url || '').replace(/\/$/, '');
const TIAP = 5 * 60_000;

module.exports = function streamer({ dir, info }) {
  const file = path.join(dir, 'streamer.json');
  let d = {}; try { d = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* belum ada */ }
  if (!/^[a-f0-9]{32}$/.test(d.id || '')) d.id = crypto.randomBytes(16).toString('hex');
  d.tampil = d.tampil === true; d.hitung = d.hitung !== false;
  const save = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(d)); };
  let saya = 'mati', cache = { at: 0, data: null }, timer, soon, last = '';

  async function call(p, body) {
    const r = await fetch(URL_PUSAT + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error('pusat ' + r.status);
    return r.json();
  }
  async function ping() {
    clearTimeout(timer); clearTimeout(soon); soon = null;
    if (!URL_PUSAT) return;
    timer = setTimeout(ping, TIAP + Math.random() * 20_000);
    try {
      if (!d.tampil && !d.hitung) { if (last !== 'mati') { await call('/sinyal', { id: d.id, mati: true }); last = 'mati'; } saya = 'mati'; return; }
      const body = { id: d.id, tampil: d.tampil, ...(d.tampil ? await info() : {}) };
      saya = (await call('/sinyal', body)).saya; last = 'nyala';
    } catch (e) { console.warn('daftar streamer:', e.message); }
  }
  const pingSoon = () => { if (URL_PUSAT && !soon) soon = setTimeout(ping, 2000); };
  if (URL_PUSAT) setTimeout(ping, 4000);

  return {
    pingSoon,
    async get() {
      if (URL_PUSAT && Date.now() - cache.at > 20_000) { try { cache = { at: Date.now(), data: await call('/daftar') }; } catch { cache = { at: Date.now() - 10_000, data: null }; } }
      return { aktif: !!URL_PUSAT, tampil: d.tampil, hitung: d.hitung, saya, ...(cache.data ? { online: cache.data.online, streamer: cache.data.streamer } : { gagal: !!URL_PUSAT }) };
    },
    async set(b) {
      if (typeof b.tampil === 'boolean') d.tampil = b.tampil;
      if (typeof b.hitung === 'boolean') d.hitung = b.hitung;
      save(); await ping(); cache.at = 0; return this.get();
    },
  };
};
