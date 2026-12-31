// Penjaga overlay di OBS. Kalau OBS dibuka lebih dulu daripada ElementChat, yang tampil bukan halaman error,
// tapi halaman kosong yang menunggu, lalu overlay-nya muncul sendiri begitu ElementChat menyala.
const OVERLAY = /^\/(overlay|gift|follow|alert|leaderboard|viewers|lagu|uid)\.html$/;
const TUNGGU = `<!DOCTYPE html><meta charset="utf-8"><title>Menunggu ElementChat</title><style>html,body{background:transparent;margin:0}</style>
<script>setInterval(async()=>{try{const r=await fetch('/health',{cache:'no-store'});if(r.ok&&(await r.json()).app==='ElementChat')location.reload()}catch(_){}},2000)</script>`;
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode !== 'navigate' || u.origin !== location.origin || !OVERLAY.test(u.pathname)) return;
  e.respondWith(fetch(e.request).catch(() => new Response(TUNGGU, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
