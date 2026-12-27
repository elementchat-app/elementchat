import { useEffect, useRef, useState } from 'react';
import { CHAT, ELEMEN, cariElemen } from '../data.js';
import { kirim, logoElemen } from '../kait.js';

const MAKS = 7;
const chat = ([name, role, text]) => ({ type: 'chat', user: { name, role, sim: true }, text });

function OverlayChat({ elemen }) {
  const ref = useRef(null), isi = useRef(CHAT.slice(0, 5).map(chat)), urut = useRef(5), jeda = useRef(0), [teks, setTeks] = useState('');
  const tambah = (m) => { isi.current = [...isi.current, m].slice(-MAKS); kirim(ref, m); };
  const contoh = () => tambah(chat(CHAT[urut.current++ % CHAT.length]));
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const t = setInterval(() => { if (!document.hidden && Date.now() > jeda.current && scrollY < innerHeight) contoh(); }, 3200);
    return () => clearInterval(t);
  }, []);
  // alamat diisi di browser, supaya onLoad pasti tertangkap
  const [src, setSrc] = useState();
  useEffect(() => setSrc(`/o/overlay.html?demo=1&auto=0&max=${MAKS}&scale=1.05&style=${elemen}`), [elemen]);
  const submit = (e) => {
    e.preventDefault(); jeda.current = Date.now() + 6000;
    const t = teks.trim(); if (t) tambah(chat(['Kamu', 'sub', t])); else contoh();
    setTeks('');
  };
  return (
    <div className="live">
      <iframe ref={ref} src={src} title="Contoh overlay chat ElementChat" onLoad={() => setTimeout(() => isi.current.forEach((m) => kirim(ref, m)), 150)} />
      <form className="say2" onSubmit={submit}>
        <label><span>Chat percobaan</span><input value={teks} onChange={(e) => setTeks(e.target.value)} maxLength={80} autoComplete="off" placeholder="Ketik chat, lihat jadinya" /></label>
        <button className="btn">Kirim</button>
      </form>
    </div>
  );
}

export default function Atas({ elemen, pilih, rilis }) {
  return (
    <div className="top">
      <main className="hero">
        <div className="say">
          <h1>Overlay chat TikTok bertema Genshin Impact</h1>
          <p>Chat, gift, follow, dan tap tap dari live-mu tampil di OBS dengan gaya yang kamu pilih. Gratis, dan kamu tidak perlu login.</p>
          <div className="act"><a className="btn" href={rilis.link}>Download untuk Windows</a><a className="btn q" href="/demo/">Coba demo di browser</a></div>
          <p className="need">Butuh Windows 10 atau 11 (64-bit) dan OBS 31 ke atas.{rilis.teks}</p>
          <fieldset className="pick"><legend>Pilih elemen: {cariElemen(elemen)[1]}</legend>
            <div>{ELEMEN.map(([k, nama]) => <button key={k} type="button" aria-label={nama} title={nama} aria-pressed={k === elemen} onClick={() => pilih(k)} style={{ '--m': `url("${logoElemen(k)}")` }}><i /></button>)}</div>
          </fieldset>
        </div>
        <OverlayChat elemen={elemen} />
      </main>
    </div>
  );
}
