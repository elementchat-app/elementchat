// Dijalankan SEKALI: menghubungkan aplikasi ke repo GitHub-mu dan membuat kunci update.
// Pemakaian: npm run siapkan -- namaakun/namarepo
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = (process.argv[2] || '').replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { console.error('Tulis nama repo-nya, contoh:\n  npm run siapkan -- namaakun/elementchat'); process.exit(1); }
const dir = path.join(os.homedir(), 'ElementChat-kunci'), key = path.join(dir, 'kunci-update.key');
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(key)) execFileSync(process.execPath, [path.join('node_modules', '@tauri-apps', 'cli', 'tauri.js'), 'signer', 'generate', '--ci', '-p', '', '-w', key], { stdio: 'ignore' });
const f = path.join('src-tauri', 'tauri.conf.json'), c = JSON.parse(fs.readFileSync(f, 'utf8'));
c.plugins.updater = { ...c.plugins.updater, pubkey: fs.readFileSync(key + '.pub', 'utf8').trim(), endpoints: [`https://github.com/${repo}/releases/latest/download/latest.json`] };
fs.writeFileSync(f, JSON.stringify(c, null, 2) + '\n');
console.log(`Selesai. Aplikasi sekarang mengambil update dari ${repo}.

Kunci update-mu ada di:
  ${key}

1. Buka https://github.com/${repo}/settings/secrets/actions
2. Klik "New repository secret"
3. Name: TAURI_SIGNING_PRIVATE_KEY
   Secret: tempel seluruh isi file kunci di atas (buka pakai Notepad)

PENTING: cadangkan folder ElementChat-kunci dan jangan dibagikan ke siapa pun.
Kalau kuncinya hilang, aplikasi yang sudah terpasang tidak bisa menerima update lagi.`);
