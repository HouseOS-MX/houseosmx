import Link from "next/link";

export default function ThreeSPage(){
  return <div className="page">
    <div className="pagehead"><div><div className="eyebrow">House OS intelligence</div><h1>The Three S</h1></div><div className="right">perception → interpretation → expectation</div></div>
    <div className="std-grid">
      <Link className="standard" href="/operations/senses"><span className="num">S1 / PERCEPTION</span><h3>Senses</h3><p>What the house can directly perceive.</p><footer><span>RAW EVIDENCE</span><span>OPEN →</span></footer></Link>
      <Link className="standard" href="/operations/signals"><span className="num">S2 / INTERPRETATION</span><h3>Signals</h3><p>What the evidence tells us deserves attention.</p><footer><span>MEANING</span><span>OPEN →</span></footer></Link>
      <Link className="standard" href="/operations/standards"><span className="num">S3 / EXPECTATION</span><h3>Standards</h3><p>What we have decided should be true.</p><footer><span>OPERATING TRUTH</span><span>OPEN →</span></footer></Link>
    </div>
  </div>;
}
