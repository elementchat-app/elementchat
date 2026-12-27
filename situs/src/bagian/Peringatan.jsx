import { GITHUB } from '../data.js';

export default function Peringatan() {
  return (
    <section className="warn" id="peringatan">
      <div>
        <h2>Windows akan memberi peringatan</h2>
        <p className="lead">Itu muncul karena ElementChat belum punya sertifikat berbayar, jadi Windows belum mengenal pembuatnya. Bukan karena ada virus yang ditemukan.</p>
        <p className="lead">Kalau kamu mengunduhnya dari halaman ini:</p>
        <ol><li>Klik <b>More info</b>.</li><li>Klik <b>Run anyway</b>.</li></ol>
        <p className="lead">Ragu? <a href={GITHUB}>Kodenya terbuka</a> dan bisa dibaca siapa saja. Jangan pasang ElementChat dari tempat lain.</p>
      </div>
      <img src="/peringatan-windows.png" width="527" height="496" loading="lazy" alt="Peringatan Windows protected your PC dengan tombol Run anyway" />
    </section>
  );
}
