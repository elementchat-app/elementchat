// Mengirim perubahan ke GitHub tanpa merilis aplikasi. Pemakaian: npm run kirim -- "ganti teks judul"
import { execFileSync } from 'node:child_process';
const pesan = process.argv.slice(2).join(' ').trim() || 'Perubahan kecil', git = (...x) => execFileSync('git', x, { stdio: 'inherit' });
git('add', '-A');
if (!execFileSync('git', ['status', '--porcelain']).toString().trim()) console.log('Tidak ada yang berubah sejak terakhir dikirim.');
else git('commit', '-m', pesan);
git('push', '-u', 'origin', 'HEAD');
console.log('\nTerkirim ke GitHub.');
