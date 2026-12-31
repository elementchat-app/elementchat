// Menyalin overlay asli dari aplikasi dan membuat halaman /demo/.
// Jalan sendiri tiap "npm run dev" dan "npm run build", jadi situs selalu memakai overlay yang sama dengan aplikasi.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), app = path.join(root, '..', 'engine', 'public'), out = path.join(root, 'public');
const read = (f) => fs.readFileSync(path.join(app, f), 'utf8').replace(/\r\n/g, '\n'), j = (v) => JSON.stringify(v).replace(/<\//g, '<\\/');
const FILES = ['overlay.html', 'alert.html', 'leaderboard.html', 'viewers.html', 'lagu.html', 'uid.html'];

for (const d of ['o', 'demo']) { fs.rmSync(path.join(out, d), { recursive: true, force: true }); fs.mkdirSync(path.join(out, d), { recursive: true }); }
for (const f of ['logo.svg', 'favicon.svg']) fs.copyFileSync(path.join(app, f), path.join(out, f));
for (const f of [...FILES, 'common.js']) fs.copyFileSync(path.join(app, f), path.join(out, 'o', f));
for (const d of ['elements', 'frames']) fs.cpSync(path.join(app, d), path.join(out, 'o', d), { recursive: true });

const abs = '/o/', elems = Object.fromEntries(fs.readdirSync(path.join(app, 'elements')).filter((f) => f.endsWith('.png')).map((f) => [f.slice(0, -4), `${abs}elements/${f}`]));
const frames = Array.from({ length: 9 }, (_, i) => `${abs}frames/f${i + 1}.png`);
const src = Object.fromEntries(FILES.map((f) => [f, read(f).replace('<script src="common.js"></script>', () => `<script>\n${read('common.js')}</script>`)]));
const setup = `<meta name="robots" content="noindex"><script>window.EC_BASE='http://localhost:3000';window.EC_PROFILE={};window.FRAMES=${j(frames)};window.ELEMS=${j(elems)};window.EC_SRC=${j(src)};
window.EC_PREVIEW=function(file,q,id){document.getElementById(id).srcdoc=EC_SRC[file].replace('<head>',()=>'<head><script>window.PARAMS='+JSON.stringify(String(q))+';window.FRAMES='+JSON.stringify(FRAMES)+';window.ELEMS='+JSON.stringify(ELEMS)+';window.SOUNDS='+JSON.stringify(file==='alert.html'&&window.EC_SOUNDS||{})+';<\\/script>')};</script>`;
const bar = '<div style="background:#2b2b30;color:#f2f1ee;text-align:center;padding:8px 12px;font-weight:500;font-size:14px">Ini demo: chat dan gift di sini hanya contoh. <a href="/" style="color:#8ff3ff">Download ElementChat</a> untuk memakainya di live-mu.</div>\n';
fs.writeFileSync(path.join(out, 'demo', 'index.html'), read('index.html').replace('<script src="bahasa.js"></script>', () => `<script>\n${read('bahasa.js')}</script>`).replace('<div class="app">', () => bar + '<div class="app">').replace('</head>', () => setup + '</head>').replaceAll('href="favicon.svg"', 'href="/favicon.svg"').replaceAll('"logo.svg"', '"/logo.svg"'));
