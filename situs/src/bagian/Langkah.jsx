export default function Langkah() {
  return (
    <section id="pasang">
      <h2>Tiga langkah, link-nya cukup dipasang sekali</h2>
      <ol className="steps">
        <li><h3>Pasang, lalu ketik username TikTok-mu</h3><p>Tidak ada password yang diminta. Aplikasinya membaca chat dari live yang sedang berjalan.</p></li>
        <li><h3>Tempel link ke OBS</h3><p>Di OBS, tambah source <b>Browser</b>, lalu tempel link dari menu Pasang di OBS, misalnya <code>http://localhost:3000/overlay.html</code>. Aplikasi dan OBS harus di PC yang sama.</p></li>
        <li><h3>Mulai live</h3><p>Biarkan ElementChat menyala. Jendelanya boleh ditutup, aplikasinya tetap jalan di dekat jam.</p></li>
      </ol>
    </section>
  );
}
