import { useState } from 'react';
import { cariElemen } from '../data.js';
import { useStreamer } from '../kait.js';

function Foto({ nama, foto }) {
  const [gagal, setGagal] = useState(false);
  return <span className="f">{!gagal && /^https:/.test(foto) ? <img src={foto} alt="" referrerPolicy="no-referrer" onError={() => setGagal(true)} /> : [...nama][0]}</span>;
}

// muncul hanya kalau ada yang sedang live
export default function Streamer() {
  const daftar = useStreamer();
  if (!daftar.length) return null;
  return (
    <section id="streamer">
      <h2>Lagi live memakai ElementChat</h2>
      <ul className="who">
        {daftar.map((s) => (
          <li key={s.u}><a href={`https://www.tiktok.com/@${encodeURIComponent(s.u)}/live`} target="_blank" rel="noreferrer" style={{ '--e': cariElemen(s.el)[3] }}>
            <Foto nama={s.nama} foto={s.foto} />
            <span className="t"><b>{s.nama}</b><small>@{s.u}</small></span>
            <span className="n">{Number(s.penonton).toLocaleString('id-ID')}<small>penonton</small></span>
          </a></li>
        ))}
      </ul>
    </section>
  );
}
