// Membuat latest.json, yang dibaca aplikasi user untuk tahu ada versi baru.
import fs from 'node:fs';
import path from 'node:path';
const [dir, repo, tag] = process.argv.slice(2), exe = fs.readdirSync(dir).find((f) => f.endsWith('-setup.exe'));
const signature = fs.readFileSync(path.join(dir, exe + '.sig'), 'utf8');
fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ version: tag.replace(/^v/, ''), pub_date: new Date().toISOString(), platforms: { 'windows-x86_64': { signature, url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(exe)}` } } }, null, 2));
