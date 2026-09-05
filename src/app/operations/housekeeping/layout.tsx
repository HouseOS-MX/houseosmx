import Link from "next/link";

export default function HousekeepingLayout({children}:{children:React.ReactNode}){
 return <>
  <div style={{display:"flex",gap:8,alignItems:"center",padding:"10px 18px",borderBottom:"1px solid var(--line, #ddd)",background:"var(--panel, #fff)"}} aria-label="Housekeeping sections">
   <span className="eyebrow" style={{marginRight:8}}>Housekeeping</span>
   <Link className="btn" href="/operations/housekeeping">Turnovers</Link>
   <Link className="btn" href="/operations/housekeeping/conditions">Stayover + bathrooms</Link>
  </div>
  {children}
 </>;
}
