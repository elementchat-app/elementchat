// Menulis isi halaman langsung ke index.html, supaya Google dan orang dengan internet lambat tidak melihat halaman kosong.
import fs from 'node:fs';
import { cetak } from '../.cetak/cetak.js';
const f = new URL('../dist/index.html', import.meta.url), h = fs.readFileSync(f, 'utf8');
if (!h.includes('<div id="root"></div>')) throw new Error('tempat isi tidak ditemukan di index.html');
fs.writeFileSync(f, h.replace('<div id="root"></div>', () => `<div id="root">${cetak()}</div>`));
fs.rmSync(new URL('../.cetak', import.meta.url), { recursive: true, force: true });
