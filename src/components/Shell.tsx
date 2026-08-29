"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { apapacho } from "@/config/properties/apapacho";

const links = [
  ["/operations/overview", "House overview", "01"],
  ["/operations/rooms", "Living house", "02"],
  ["/operations/simulation", "Simulation deck", "03"],
  ["/app", "Shift execution", "04"],
  ["/operations/handover", "Handover", "05"],
  ["/operations", "Command center", "06"],
  ["/operations/guest-care", "Guest care", "07"],
  ["/operations/guest-intelligence", "Guest intelligence", "08"],
  ["/operations/events", "Event command", "09"],
  ["/operations/bar", "Bar dashboard", "10"],
  ["/owner", "Financial health", "11"],
  ["/operations/money", "Money control", "12"],
  ["/operations/standards", "Standards + audits", "13"],
  ["/operations/audit", "Audit trail", "14"],
];

const roles = ["General Manager", "Owner", "Reception", "Cleaning", "Bar", "Bar Manager", "Night Staff", "Maintenance", "Volunteer"];
const roleRoutes: Record<string,string> = { Owner:"/owner", "General Manager":"/operations/overview", Reception:"/app", Cleaning:"/app", Bar:"/app", "Bar Manager":"/app", "Night Staff":"/app", Maintenance:"/app", Volunteer:"/app" };
const ACTION_KEY = "houseos-3.11-actions";
const ROLE_KEY = "houseos-3.11-role";

type ActionType = "search" | "cash" | "payment" | "request" | "guest" | "exception" | null;

type ActionRecord = { id:string; type:string; time:string; role:string; title:string; detail:string; meta?:Record<string,string> };

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [role,setRole] = useState("General Manager");
  const [action,setAction] = useState<ActionType>(null);
  const [search,setSearch] = useState("");
  const [toast,setToast] = useState("");

  useEffect(()=>{ const stored=window.localStorage.getItem(ROLE_KEY); if(stored && roles.includes(stored)) setRole(stored); },[]);
  const flash=(message:string)=>{ setToast(message); window.setTimeout(()=>setToast(""),2200); };
  const changeRole=(next:string)=>{ setRole(next); window.localStorage.setItem(ROLE_KEY,next); flash(next==="Owner"?"Owner view loaded":`${next} view loaded`); router.push(roleRoutes[next]||"/operations/overview"); };
  const saveAction=(record:Omit<ActionRecord,"id"|"time"|"role">)=>{ let list:ActionRecord[]=[]; try{list=JSON.parse(window.localStorage.getItem(ACTION_KEY)||"[]")}catch{}; const row={...record,id:`A-${Date.now()}`,time:new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}),role}; window.localStorage.setItem(ACTION_KEY,JSON.stringify([row,...list].slice(0,100))); setAction(null); flash(`${record.title} saved`); };
  const submit=(e:FormEvent<HTMLFormElement>,type:Exclude<ActionType,"search"|null>)=>{e.preventDefault();const fd=new FormData(e.currentTarget);const title=String(fd.get("title")||type);const detail=String(fd.get("detail")||"");const meta:Record<string,string>={};fd.forEach((v,k)=>{if(k!=="title"&&k!=="detail")meta[k]=String(v)});saveAction({type,title,detail,meta});if(type==="cash"||type==="payment")router.push("/operations/money");if(type==="guest"||type==="request")router.push("/operations/guest-care");if(type==="exception")router.push("/operations");};
  const searchResults=useMemo(()=>{if(!search.trim())return [];const q=search.toLowerCase();return links.filter(([,label])=>label.toLowerCase().includes(q)).slice(0,8)},[search]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidehead"><div className="brandline"><span className="mark" />HOUSE OS</div><span className="build">L3.11</span></div>
        <div className="navlabel">Operate</div>
        <nav>{links.slice(0,10).map(([href,label,number])=><Link key={href} href={href} className={pathname===href?"active":""}><span>{label}</span><small>{number}</small></Link>)}</nav>
        <div className="navlabel">Owner</div><nav>{links.slice(10,12).map(([href,label,number])=><Link key={href} href={href} className={pathname===href?"active":""}><span>{label}</span><small>{number}</small></Link>)}</nav>
        <div className="navlabel">System memory</div><nav>{links.slice(12).map(([href,label,number])=><Link key={href} href={href} className={pathname===href?"active":""}><span>{label}</span><small>{number}</small></Link>)}</nav>
        <div className="sidebottom"><div className="avatar">{role.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><b>{role==="Owner"?"Owner view":"Prototype operator"}</b><span>{role} view</span></div></div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="property"><i /> <div><b>{apapacho.name}</b><span>Centro Histórico · CDMX · {apapacho.bedCount} beds · {apapacho.privateRoomCount} private rooms</span></div></div>
          <div className="topactions">
            <button className="btn simtop" onClick={()=>router.push("/operations/simulation")}><span className="pulse"/> SIM <b>07:00</b></button>
            <select className="role-select" value={role} aria-label="Role" onChange={e=>changeRole(e.target.value)}>{roles.map(r=><option key={r}>{r}</option>)}</select>
            <button className="btn" onClick={()=>setAction("search")}>⌘ Search</button>
            <button className="btn" onClick={()=>setAction("cash")}>+ Cash</button><button className="btn" onClick={()=>setAction("payment")}>+ Payment</button><button className="btn" onClick={()=>setAction("request")}>+ Request</button><button className="btn primary" onClick={()=>setAction("guest")}>+ Guest issue</button><button className="btn" onClick={()=>setAction("exception")}>+ Exception</button>
          </div>
        </header>
        {children}
      </main>
      {action && <div className="action-scrim" onMouseDown={()=>setAction(null)}><section className="action-drawer" onMouseDown={e=>e.stopPropagation()}>
        <div className="drawerhead"><div><div className="eyebrow">House OS quick action</div><h2>{action==="search"?"Find anything in the house.":action==="cash"?"Cash request":action==="payment"?"Payment request":action==="request"?"Guest request":action==="guest"?"Log guest issue":"Report exception"}</h2></div><button className="close" onClick={()=>setAction(null)}>×</button></div>
        {action==="search" ? <><div className="field"><label>Search</label><input autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="wifi, bathroom, money, room, event…"/></div><div className="search-results">{searchResults.length?searchResults.map(([href,label])=><button key={href} onClick={()=>{setAction(null);router.push(href)}}><b>{label}</b><span>{href}</span></button>):<p className="policy">Search spans House OS modules in this parity build.</p>}</div></>:
        <form onSubmit={e=>submit(e,action as Exclude<ActionType,"search"|null>)}>
          {(action==="cash"||action==="payment")&&<><div className="field"><label>{action==="cash"?"Purpose":"Vendor / payment"}</label><input name="title" required placeholder={action==="cash"?"What is the cash for?":"Vendor or payment purpose"}/></div><div className="formgrid"><div className="field"><label>Amount MXN</label><input name="amount" type="number" min="0" required/></div><div className="field"><label>Due</label><input name="due" placeholder="Today 18:00"/></div></div></>}
          {action==="request"&&<><div className="field"><label>Guest / room / reservation</label><input name="guest" placeholder="Room 15 · Ana"/></div><div className="field"><label>Request</label><input name="title" required placeholder="What did the guest ask for?"/></div></>}
          {action==="guest"&&<><div className="field"><label>Guest / room / reservation</label><input name="guest" placeholder="Room 15 · Ana"/></div><div className="formgrid"><div className="field"><label>Category</label><select name="category" defaultValue="Wi-Fi"><option>Wi-Fi</option><option>Cleanliness</option><option>Maintenance</option><option>Noise</option><option>Payment</option><option>Bed Bugs</option><option>Other</option></select></div><div className="field"><label>Severity</label><select name="severity" defaultValue="medium"><option>low</option><option>medium</option><option>high</option><option>critical</option></select></div></div><input type="hidden" name="title" value="Guest issue"/></>}
          {action==="exception"&&<><div className="field"><label>Exception</label><input name="title" required placeholder="Observable problem"/></div><div className="formgrid"><div className="field"><label>Owner</label><input name="owner" placeholder="Who owns the outcome?"/></div><div className="field"><label>Deadline</label><input name="deadline" placeholder="When must it be true?"/></div></div></>}
          <div className="field"><label>Observable facts / detail</label><textarea name="detail" required placeholder="Describe what is true now. Keep it factual."/></div>
          <div className="actions"><button type="button" className="btn" onClick={()=>setAction(null)}>Cancel</button><button className="btn primary" type="submit">Save + route</button></div>
        </form>}
      </section></div>}
      {toast&&<div className="toast">{toast}</div>}
    </div>
  );
}
