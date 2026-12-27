import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FITUR } from '../data.js';
import { kirim } from '../kait.js';

const GIFT = { 5: ['zhongli.pillar', 'Galaxy', 1000], 4: ['Furina99', 'Confetti', 100], 3: ['Lumine', 'Rose', 1] };
const gift = (k) => ({ type: 'gift', user: { name: GIFT[k][0], role: 'follower', sim: true }, gift: { name: GIFT[k][1], diamonds: GIFT[k][2], count: 1 } });
const follow = { type: 'follow', user: { name: 'Kaeya Fans', sim: true } };
const useUkur = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// overlay digambar di ukuran aslinya (sama seperti di OBS), lalu dikecilkan sesuai lebar panel
function Layar({ lebar, tinggi, src, judul, frame, onLoad }) {
  const kotak = useRef(null), [s, setS] = useState(0);
  useUkur(() => { const ukur = () => setS(kotak.current.clientWidth / lebar), o = new ResizeObserver(ukur); ukur(); o.observe(kotak.current); return () => o.disconnect(); }, [lebar]);
  return <div className="fit" ref={kotak} style={{ aspectRatio: `${lebar} / ${tinggi}` }}><iframe ref={frame} src={src} title={judul} onLoad={onLoad} style={{ width: lebar, height: tinggi, transform: `scale(${s})` }} /></div>;
}

export default function Panggung({ elemen }) {
  const wadah = useRef(null), alert = useRef(null), [dekat, setDekat] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([x]) => { if (x.isIntersecting) { setDekat(true); o.disconnect(); } }, { rootMargin: '200px' });
    o.observe(wadah.current); return () => o.disconnect();
  }, []);
  const alamat = (f, q = '') => (dekat ? `/o/${f}?demo=1${q}&style=${elemen}` : undefined);
  return (
    <section>
      <h2>Gift besar harus kerasa besar</h2>
      <p className="lead">Coba sendiri. Ini overlay yang sama persis dengan yang nanti tampil di stream-mu.</p>
      <div className="stage" ref={wadah}>
        <div className="panel">
          <Layar lebar={900} tinggi={580} frame={alert} judul="Contoh alert gift dan follow" src={alamat('alert.html', '&auto=0&sound=0&min=1')} onLoad={() => dekat && setTimeout(() => kirim(alert, gift(5)), 200)} />
          <div className="give">
            <button className="btn m" onClick={() => kirim(alert, gift(5))}>Gift 1.000 koin</button>
            <button className="btn" onClick={() => kirim(alert, gift(4))}>Gift 100 koin</button>
            <button className="btn" onClick={() => kirim(alert, gift(3))}>Gift 1 koin</button>
            <button className="btn" onClick={() => kirim(alert, follow)}>Follow</button>
          </div>
        </div>
        <div className="side">
          <div className="panel"><Layar lebar={420} tinggi={404} judul="Contoh leaderboard tap tap" src={alamat('leaderboard.html', '&n=5')} /></div>
          <div className="panel"><Layar lebar={400} tinggi={112} judul="Contoh jumlah penonton" src={alamat('viewers.html')} /></div>
        </div>
      </div>
      <dl className="has">{FITUR.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    </section>
  );
}
