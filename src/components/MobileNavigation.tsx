"use client";

import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {useState} from "react";
import {useAccessSession} from "@/components/AccessGate";

const primary=[
  {href:"/operations/overview",label:"Overview",icon:"⌂"},
  {href:"/operations/housekeeping",label:"Housekeeping",icon:"✓"},
  {href:"/app",label:"Shift",icon:"→"},
  {href:"/operations",label:"Command",icon:"◎",exact:true},
] as const;

const sections=[
  {label:"Operate",items:[
    ["/operations/rooms","Living house"],["/operations/handover","Handover"],["/operations/guest-care","Guest care"],["/operations/guest-intelligence","Guest intelligence"],["/operations/events","Event command"],["/operations/bar","Bar dashboard"],
  ]},
  {label:"Owner",items:[["/owner","Financial health"],["/operations/money","Money control"]]},
  {label:"System memory",items:[["/operations/standards","Standards + audits"],["/operations/audit","Audit trail"]]},
  {label:"Tools",items:[
    ["/tools","Tools home"],["/tools/schedule","Schedule"],["/tools/calendar","House calendar"],["/tools/events","Event builder"],["/tools/marketing","Marketing"],["/tools/checklists","Checklist builder"],["/tools/standards","Standard builder"],["/tools/reports","Reports"],["/tools/training","Training"],["/tools/messages","Messages"],["/tools/property","Property brain"],["/tools/maintenance","Maintenance"],
  ]},
] as const;

export function MobileNavigation(){
  const pathname=usePathname();const router=useRouter();const {user,logout}=useAccessSession();const [open,setOpen]=useState(false);
  const active=(href:string,exact=false)=>exact?pathname===href:pathname===href||pathname.startsWith(`${href}/`);
  const go=(href:string)=>{setOpen(false);router.push(href)};
  return <>
    <nav className="mobile-bottom-nav" aria-label="House OS mobile navigation">
      {primary.map(item=><button key={item.href} className={active(item.href,"exact" in item&&Boolean(item.exact))?"active":""} onClick={()=>go(item.href)}><span className="mobile-nav-icon">{item.icon}</span><span>{item.label}</span></button>)}
      <button className={open?"active":""} onClick={()=>setOpen(true)} aria-expanded={open}><span className="mobile-nav-icon more">•••</span><span>More</span></button>
    </nav>
    {open&&<div className="mobile-more-scrim" onMouseDown={()=>setOpen(false)}><section className="mobile-more-drawer" onMouseDown={e=>e.stopPropagation()} aria-label="House OS navigation menu">
      <div className="mobile-more-handle"/>
      <div className="mobile-more-head"><div><div className="eyebrow">House OS / navigation</div><h2>More</h2></div><button className="mobile-more-close" onClick={()=>setOpen(false)} aria-label="Close navigation">×</button></div>
      <div className="mobile-account"><div className="mobile-account-avatar">{user.displayName.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><b>{user.displayName}</b><span>{user.role}</span></div><i>LIVE</i></div>
      <div className="mobile-more-sections">{sections.map(section=><div className="mobile-more-section" key={section.label}><h3>{section.label}</h3><div className="mobile-more-grid">{section.items.map(([href,label])=><Link key={href} href={href} className={active(href,href==="/tools")?"active":""} onClick={()=>setOpen(false)}><span>{label}</span><small>→</small></Link>)}</div></div>)}</div>
      <div className="mobile-account-actions"><Link className="btn" href="/tools/access" onClick={()=>setOpen(false)}>Team access</Link><button className="btn" onClick={()=>void logout()}>Logout</button></div>
    </section></div>}
  </>;
}
