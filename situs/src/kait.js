import { useEffect, useState } from 'react';
import { DAFTAR, REPO, UNDUH } from './data.js';

export const logoElemen = (k) => `/o/elements/${k}.png`;
// mengirim chat/gift contoh ke overlay di dalam iframe
export const kirim = (ref, pesan) => ref.current?.contentWindow?.postMessage({ ecSim: pesan }, '*');

export function useRilis() {
  const [r, setR] = useState({ link: UNDUH, teks: '' });
  useEffect(() => {
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then((x) => (x.ok ? x.json() : null)).then((d) => {
      const a = d?.assets.find((x) => /-setup\.exe$/.test(x.name));
      if (a) setR({ link: a.browser_download_url, teks: ` Versi ${d.tag_name.replace('v', '')}, ${Math.round(a.size / 1048576)}\u00a0MB.` });
    }).catch(() => {});
  }, []);
  return r;
}

export function useStreamer() {
  const [l, setL] = useState([]);
  useEffect(() => { fetch(DAFTAR).then((r) => r.json()).then((d) => setL((d.streamer || []).slice(0, 12))).catch(() => {}); }, []);
  return l;
}
