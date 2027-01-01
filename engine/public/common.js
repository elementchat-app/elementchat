// Bagian yang dipakai bersama oleh overlay leaderboard, jumlah penonton, request lagu, dan antrean UID.
const P=new URLSearchParams(window.PARAMS||location.search);
// bahasa teks overlay: lang=en untuk Inggris, selain itu Indonesia
const EN=P.get('lang')==='en', L=(id,en)=>EN?en:id, LOC=EN?'en-US':'id-ID';
const STYLE=(P.get('style')||'cryo').toLowerCase(), USER=(P.get('u')||'').replace(/^@/,''), DEMO=P.get('demo')==='1', AUTO=P.get('auto')!=='0';
const FRAME=P.get('frame')!=='0', FT=(P.get('fans')||'10,20').split(',').map(Number);
const COL={cryo:['#8ff3ff','#3f78c4','#14234a'],pyro:['#ffb27a','#e0482c','#3a120c'],hydro:['#7fd4ff','#1f7fe0','#0b2142'],electro:['#e2b6ff','#9a4fe0','#24113d'],dendro:['#c4f27a','#5aa62c','#16300c'],anemo:['#9ff5d9','#2fb394','#0c2e28'],geo:['#ffe08a','#d19a2a','#33240a']};
const ELEM=COL[STYLE]?STYLE:'cryo';{const r=document.documentElement.style;COL[ELEM].forEach((c,i)=>r.setProperty('--c'+(i+1),c));r.setProperty('--glow','transparent');r.setProperty('--scale',+(P.get('scale')||1));r.setProperty('--bga',Math.max(0,Math.min(100,+(P.get('bg')??85)))/100)}
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const elemSrc=k=>(window.ELEMS&&ELEMS[k])||`elements/${k}.png`, frameSrc=n=>(window.FRAMES&&FRAMES[n-1])||`frames/f${n}.png`;
function frameOf(u){u=u||{};const f=u.fans||0;if(u.role==='host')return 6;if(u.role==='mod')return 5;if(f>=FT[1])return 9;if(f>=FT[0])return 8;if(f>0)return 7;return {sub:4,friend:3,follower:2}[u.role]||1;}
function fav(u,s){u=u||{};const bg=u.avatar?`style="background-image:url('${esc(u.avatar)}')"`:'';
  return `<div class="fav${FRAME?'':' nf'}" style="--s:${s}px"><div class="av" ${bg}>${u.avatar?'':esc((u.name||'?').trim().charAt(0).toUpperCase())}</div>${FRAME?`<img class="fr" src="${frameSrc(frameOf(u))}" alt="">`:''}</div>`;}
// foto contoh: logo ElementChat dengan warna berbeda per nama
function demoAva(n,h){if(!h)h=[...String(n)].reduce((a,c)=>(a*31+c.charCodeAt(0))%360,7);
  const s=`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${h},62%,56%)'/><stop offset='1' stop-color='hsl(${h+30},60%,26%)'/></linearGradient></defs><rect width='512' height='512' fill='url(#g)'/><g transform='translate(83 173) scale(.92)' fill='#fff'><g transform='translate(76 0) skewX(-23)'><path d='M0 0H300A40 40 0 0 1 260 40H40V70H126A40 40 0 0 1 86 110H40V140H132V180H0Z'/><path d='M152 60H192V140H290A40 40 0 0 1 250 180H192A40 40 0 0 1 152 140Z'/></g></g></svg>`;return 'data:image/svg+xml;base64,'+btoa(s);}
addEventListener('message',e=>{if(parent!==window&&e.source===parent&&e.data&&e.data.ecSim){if(!window.MAN){window.MAN=true;if(DEMO&&window.onManual)onManual()}window.onEvent&&onEvent(e.data.ecSim)}});
function start(){if(DEMO||!USER)return;const ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws?k=${/leaderboard/.test(location.pathname)?'top':/lagu/.test(location.pathname)?'song':/uid/.test(location.pathname)?'uid':'view'}&user=${encodeURIComponent(USER)}`);
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(_){return}if(m.type==='cfg'){if(window.EC_REV&&m.rev!==EC_REV)location.reload();return}onEvent(m)};ws.onclose=()=>setTimeout(start,3000);}
