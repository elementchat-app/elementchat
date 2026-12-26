// Menyiapkan "mesin" ElementChat untuk dibungkus ke aplikasi:
// 1. server.js + semua library jadi satu file, 2. salin dashboard & overlay, 3. ambil Node.js resmi.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NODE = 'v24.24.0';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src-tauri', 'mesin'), bin = path.join(root, 'src-tauri', 'bin');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(bin, { recursive: true });

await build({ entryPoints: [path.join(root, 'engine', 'server.js')], outfile: path.join(out, 'server.cjs'), bundle: true, platform: 'node', target: 'node24', format: 'cjs', external: ['bufferutil', 'utf-8-validate'], logLevel: 'warning' });
fs.cpSync(path.join(root, 'engine', 'public'), path.join(out, 'public'), { recursive: true });

const triple = process.env.TAURI_ENV_TARGET_TRIPLE || execFileSync('rustc', ['-vV']).toString().match(/host: (.*)/)[1].trim();
const win = triple.includes('windows'), file = path.join(bin, `elementchat-engine-${triple}${win ? '.exe' : ''}`), tag = file + '.versi';
if (!fs.existsSync(file) || !fs.existsSync(tag) || fs.readFileSync(tag, 'utf8') !== NODE) {
  if (win) {
    if (!triple.startsWith('x86_64')) throw new Error('Baru mendukung Windows 64-bit');
    const base = `https://nodejs.org/dist/${NODE}/`, get = async (u) => { const r = await fetch(base + u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
    const [exe, sums] = await Promise.all([get('win-x64/node.exe'), get('SHASUMS256.txt')]);
    const want = sums.toString().split('\n').find((l) => l.endsWith('  win-x64/node.exe'))?.split(' ')[0];
    if (createHash('sha256').update(exe).digest('hex') !== want) throw new Error('File Node.js tidak cocok dengan checksum resminya');
    fs.writeFileSync(file, exe);
  } else { fs.copyFileSync(process.execPath, file); fs.chmodSync(file, 0o755); }
  fs.writeFileSync(tag, NODE);
}
console.log(`Mesin siap (${triple}, Node ${NODE})`);
