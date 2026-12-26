// Server kecil ElementChat (Cloudflare Workers): jumlah pengguna dan daftar streamer yang sedang live.
// Alamat IP tidak disimpan. Nama hanya tampil kalau user menyalakannya DAN kamu menyetujuinya.
import { DurableObject } from 'cloudflare:workers';
import ADMIN from './admin.html';

const BASI = 11 * 60_000;                 // aplikasi mengirim sinyal tiap 5 menit
const ELEMEN = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo'];
const FOTO = /^https:\/\/[a-z0-9.-]+\.tiktokcdn(-[a-z]+)?\.com\/[^\s"'<>]{1,900}$/i;
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store', ...h } });

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p === '/admin' && req.method === 'GET') return new Response(ADMIN, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
    if (!['/sinyal', '/daftar', '/admin/data', '/admin/putusan'].includes(p)) return json({ error: 'tidak ada' }, 404);
    if (Number(req.headers.get('content-length') || 0) > 4096) return json({ error: 'terlalu besar' }, 413);
    return env.PUSAT.get(env.PUSAT.idFromName('utama')).fetch(req);
  },
};

export class Pusat extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql; this.jatah = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sinyal (id TEXT PRIMARY KEY, t INTEGER, u TEXT, nama TEXT, foto TEXT, el TEXT, live INTEGER, penonton INTEGER);
      CREATE TABLE IF NOT EXISTS izin (u TEXT, id TEXT, status TEXT, nama TEXT, foto TEXT, t INTEGER, PRIMARY KEY (u, id));`);
  }
  rows(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  // batas per alamat, hanya di memori
  boleh(kunci, max) {
    const now = Date.now(); let j = this.jatah.get(kunci);
    if (!j || now - j.t > 600_000) { if (this.jatah.size > 20_000) this.jatah.clear(); j = { t: now, n: 0 }; this.jatah.set(kunci, j); }
    return ++j.n <= max;
  }
  online() { return this.rows('SELECT COUNT(*) n FROM sinyal WHERE t > ?', Date.now() - BASI)[0].n; }

  async fetch(req) {
    const p = new URL(req.url).pathname, ip = req.headers.get('cf-connecting-ip') || '-';
    if (p === '/daftar') {
      const list = this.rows(`SELECT s.u, s.nama, s.foto, s.el, s.penonton FROM sinyal s JOIN izin i ON i.u = s.u AND i.id = s.id
        WHERE i.status = 'tampil' AND s.live = 1 AND s.t > ? GROUP BY s.u ORDER BY RANDOM() LIMIT 100`, Date.now() - BASI);
      return json({ online: this.online(), streamer: list }, 200, { 'cache-control': 'public, max-age=20' });
    }
    if (p === '/sinyal') {
      if (req.method !== 'POST') return json({ error: 'pakai POST' }, 405);
      if (!this.boleh('s' + ip, 120)) return json({ error: 'terlalu sering' }, 429);
      const b = await req.json().catch(() => null), id = b && String(b.id || '');
      if (!/^[a-f0-9]{32}$/.test(id || '')) return json({ error: 'id tidak dikenal' }, 400);
      if (b.mati) { this.rows('DELETE FROM sinyal WHERE id = ?', id); return json({ online: this.online(), saya: 'mati' }); }
      let u = b.tampil ? String(b.u || '').toLowerCase() : ''; if (!/^[a-z0-9._]{2,24}$/.test(u)) u = '';
      const nama = u ? [...String(b.nama || u).replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')].slice(0, 40).join('') : '';
      const foto = u && FOTO.test(b.foto || '') ? b.foto : '', el = ELEMEN.includes(b.el) ? b.el : 'cryo';
      const n = Math.max(0, Math.min(10_000_000, Math.floor(Number(b.penonton)) || 0)), now = Date.now();
      this.rows('INSERT OR REPLACE INTO sinyal VALUES (?,?,?,?,?,?,?,?)', id, now, u, nama, foto, u ? el : '', u && b.live ? 1 : 0, u ? n : 0);
      let saya = 'mati';
      if (u) {
        const i = this.rows('SELECT status FROM izin WHERE u = ? AND id = ?', u, id)[0];
        if (!i && this.boleh('i' + ip, 10)) this.rows("INSERT INTO izin VALUES (?,?,'menunggu',?,?,?)", u, id, nama, foto, now);
        else if (i) this.rows('UPDATE izin SET nama = ?, foto = ? WHERE u = ? AND id = ?', nama, foto, u, id);
        saya = i ? i.status : 'menunggu';
      }
      if (Math.random() < .02) this.rows('DELETE FROM sinyal WHERE t < ?', now - 86_400_000);
      return json({ online: this.online(), saya });
    }
    // ----- admin -----
    const g = this.jatah.get('a' + ip);
    if (g && g.n >= 10 && Date.now() - g.t < 600_000) return json({ error: 'Terlalu banyak percobaan, tunggu 10 menit' }, 429);
    if (!await this.cekSandi(req.headers.get('authorization') || '')) { this.boleh('a' + ip, 10); return json({ error: 'Sandi salah' }, 401); }
    if (p === '/admin/putusan' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (!['tampil', 'ditolak'].includes(b.status)) return json({ error: 'putusan tidak dikenal' }, 400);
      this.rows('UPDATE izin SET status = ? WHERE u = ? AND id = ?', b.status, String(b.u), String(b.id));
    }
    return json({ online: this.online(), izin: this.rows(`SELECT i.*, COALESCE(s.live, 0) live FROM izin i LEFT JOIN sinyal s ON s.id = i.id AND s.u = i.u AND s.t > ? ORDER BY i.status = 'menunggu' DESC, i.t DESC LIMIT 500`, Date.now() - BASI) }, 200, { 'access-control-allow-origin': 'null' });
  }
  async cekSandi(h) {
    const s = this.env.SANDI_ADMIN || ''; if (s.length < 12) return false; // belum dipasang atau terlalu pendek
    const e = new TextEncoder(), d = (x) => crypto.subtle.digest('SHA-256', e.encode(x));
    const [a, b] = await Promise.all([d(h), d('Bearer ' + s)]);
    return crypto.subtle.timingSafeEqual(a, b);
  }
}
