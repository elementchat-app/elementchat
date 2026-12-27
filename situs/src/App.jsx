import { useEffect, useState } from 'react';
import { cariElemen } from './data.js';
import { logoElemen, useRilis } from './kait.js';
import Navigasi from './bagian/Navigasi.jsx';
import Atas from './bagian/Atas.jsx';
import Panggung from './bagian/Panggung.jsx';
import Langkah from './bagian/Langkah.jsx';
import Peringatan from './bagian/Peringatan.jsx';
import Streamer from './bagian/Streamer.jsx';
import Tanya from './bagian/Tanya.jsx';
import Kaki from './bagian/Kaki.jsx';

export default function App() {
  const [elemen, setElemen] = useState('cryo'), rilis = useRilis();
  // warna seluruh halaman mengikuti elemen yang dipilih
  useEffect(() => {
    const [, , c1, c2] = cariElemen(elemen), s = document.documentElement.style;
    s.setProperty('--c1', c1); s.setProperty('--c2', c2); s.setProperty('--elm', `url("${logoElemen(elemen)}")`);
  }, [elemen]);
  return (
    <>
      <Navigasi rilis={rilis} />
      <Atas elemen={elemen} pilih={setElemen} rilis={rilis} />
      <Panggung elemen={elemen} />
      <Langkah />
      <Peringatan />
      <Streamer />
      <Tanya />
      <Kaki rilis={rilis} />
    </>
  );
}
