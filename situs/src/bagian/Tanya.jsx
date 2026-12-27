import { TANYA } from '../data.js';

export default function Tanya() {
  return (
    <section className="ask" id="tanya">
      <h2>Yang sering ditanyakan</h2>
      <div>{TANYA.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
    </section>
  );
}
