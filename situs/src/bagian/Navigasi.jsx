export default function Navigasi({ rilis }) {
  return (
    <nav className="nav" aria-label="Utama">
      <a className="lg" href="#"><img src="/logo.svg" alt="" width="59" height="28" />ElementChat</a>
      <a href="#pasang">Cara pasang</a><a href="#tanya">Tanya jawab</a><a href="/demo/">Demo</a>
      <a className="btn" href={rilis.link}>Download</a>
    </nav>
  );
}
