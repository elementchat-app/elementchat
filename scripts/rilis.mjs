// Merilis versi baru. Pemakaian: npm run rilis -- 0.9.1
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const v = (process.argv[2] || '').replace(/^v/, '');
const old = JSON.parse(fs.readFileSync('package.json', 'utf8')).version, n = (x) => x.split('.').map(Number);
if (!/^\d+\.\d+\.\d+$/.test(v)) { console.error(`Tulis versinya, contoh: npm run rilis -- 0.9.1 (sekarang ${old})`); process.exit(1); }
const [a, b] = [n(v), n(old)], d = a.map((x, i) => x - b[i]).find((x) => x) || 0;
if (d < 0) { console.error(`Versi baru harus lebih besar dari ${old}`); process.exit(1); }
if (!JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey) { console.error('Jalankan dulu: npm run siapkan -- namaakun/namarepo'); process.exit(1); }
for (const f of ['package.json', 'package-lock.json']) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.version = v; if (j.packages) j.packages[''].version = v; fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n'); }
const git = (...x) => execFileSync('git', x, { stdio: 'inherit' });
git('add', '-A'); try { git('commit', '-m', `ElementChat ${v}`); } catch { /* tidak ada perubahan */ }
if (execFileSync('git', ['tag', '-l', `v${v}`]).toString().trim()) { console.error(`Versi ${v} sudah pernah dirilis. Pakai angka yang lebih besar.`); process.exit(1); }
git('tag', `v${v}`); git('push', '-u', 'origin', 'HEAD'); git('push', 'origin', `v${v}`); // dipisah: GitHub bisa melewatkan tag yang dikirim bareng branch baru
console.log(`\nVersi ${v} sedang dibangun GitHub. Lihat tab Actions, sekitar 10-15 menit.`);
