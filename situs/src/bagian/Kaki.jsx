import { GITHUB } from '../data.js';

export default function Kaki({ rilis }) {
  return (
    <footer>
      <h2>Pasang sebelum live berikutnya</h2>
      <a className="btn" href={rilis.link}>Download untuk Windows</a>
      <p className="leg">ElementChat adalah proyek penggemar, gratis, dan tidak berafiliasi dengan HoYoverse atau TikTok. Genshin Impact beserta aset gamenya © HoYoverse. <a href={GITHUB}>Kode di GitHub</a></p>
    </footer>
  );
}
