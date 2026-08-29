"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";
import { apapacho } from "@/config/properties/apapacho";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { ExpenseCategoryFields } from "@/components/ExpenseCategoryFields";
import type { CashRequest, ExpenseCategory, UiRole } from "@/domain/types";

const links=[
  ["/operations/overview","House overview","01"],["/operations/rooms","Living house","02"],["/operations/simulation","Simulation deck","03"],["/app","Shift execution","04"],["/operations/handover","Handover","05"],["/operations","Command center","06"],["/operations/guest-care","Guest care","07"],["/operations/guest-intelligence","Guest intelligence","08"],["/operations/events","Event command","09"],["/operations/bar","Bar dashboard","10"],["/owner","Financial health","11"],["/operations/money","Money control","12"],["/operations/standards","Standards + audits","13"],["/operations/audit","Audit trail","14"],
];
const toolLinks=[
  ["/tools","Tools","T0"],["/tools/schedule","Schedule","T1"],["/tools/calendar","House calendar","T2"],["/tools/events","Event builder","T3"],["/tools/marketing","Marketing","T4"],["/tools/checklists","Checklist builder","T5"],["/tools/standards","Standard builder","T6"],["/tools/reports","Reports","T7"],["/tools/training","Training","T8"],["/tools/messages","Messages","T9"],["/tools/property","Property brain","T10"],["/tools/maintenance","Maintenance","T11"],
];
const roles:UiRole[]=["General Manager","Owner","Reception","Cleaning","Bar","Bar Manager","Night Staff","Maintenance","Volunteer"];
const roleRoutes:Record<UiRole,string>={Owner:"/owner","General Manager":"/operations/overview",Reception:"/app",Cleaning:"/app",Bar:"/app","Bar Manager":"/app","Night Staff":"/app",Maintenance:"/app",Volunteer:"/app"};
const ownerOptions=["General Manager","Reception","Cleaning","Bar Manager","Night Staff","Maintenance","Volunteer"];
const commonLocations=["No room / not applicable","Reception","Bar","4F rooftop","Kitchen","Common area","1F bathroom","2F bathroom","3F bathroom","Entrance / street","Storage"];
const roomOptions=apapacho.rooms.map(r=>({value:r.id,label:`Room ${r.id.replace("room-","").padStart(2,"0")} · ${r.name}`}));
const locationLabel=(value:string)=>roomOptions.find(r=>r.value===value)?.label||value;
const cashSources:Array<[CashRequest["source"],string]>=[["PETTY_CASH","Petty cash"],["RECEPTION_DRAWER","Reception drawer"],["BAR_DRAWER","Bar drawer"]];
type ActionType="search"|"cash"|"payment"|"request"|"guest"|"exception"|null;
const clock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;

export function Shell({children}:{children:React.ReactNode}){
  const pathname=usePathname(); const router=useRouter();
  const {state,setRole,addGuestCase,createPayment,createCashRequest,addAudit}=useHouseRuntime(); const role=state.role;
  const [action,setAction]=useState<ActionType>(null); const [search,setSearch]=useState(""); const [toast,setToast]=useState("");
  const flash=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(""),2200)};
  const changeRole=(next:UiRole)=>{setRole(next);flash(`${next} view loaded`);router.push(roleRoutes[next])};
  const navActive=(href:string)=>href==="/tools"?pathname===href:pathname===href||pathname.startsWith(`${href}/`);
  const submit=(e:FormEvent<HTMLFormElement>,type:Exclude<ActionType,"search"|null>)=>{
    e.preventDefault(); const fd=new FormData(e.currentTarget); const detail=String(fd.get("detail")||"");
    const category:ExpenseCategory={level1:String(fd.get("expenseLevel1")||"Operations"),level2:String(fd.get("expenseLevel2")||"Guest Services"),level3:String(fd.get("expenseLevel3")||"Toiletries & Consumables")};
    if(type==="guest"||type==="request"){
      const guestCategory=type==="request"?"Request":String(fd.get("category")||"Other");
      const guest=String(fd.get("guest")||"Guest not entered");
      const severity=(String(fd.get("severity")||"medium")) as "low"|"medium"|"high"|"critical";
      const location=String(fd.get("location")||"No room / not applicable");
      const roomId=location.startsWith("room-")?location:undefined;
      const opsOwner=guestCategory==="Wi-Fi"||guestCategory==="Maintenance"?"Maintenance":guestCategory==="Cleanliness"?"Cleaning":guestCategory==="Noise"?"Bar Manager":guestCategory==="Payment"?"Reception Manager":guestCategory==="Bed Bugs"?"Management":"Reception";
      addGuestCase({guest,category:guestCategory,severity:guestCategory==="Bed Bugs"&&severity!=="critical"?"high":severity,detail:detail||String(fd.get("title")||"Guest request"),guestOwner:"Reception",opsOwner,containment:guestCategory==="Bed Bugs",roomId,location:locationLabel(location)});
      router.push("/operations/guest-care");
    } else if(type==="payment") {
      createPayment(String(fd.get("title")||"Vendor"),detail||"Payment request",Number(fd.get("amount")||0),String(fd.get("due")||"Today"),String(fd.get("owner")||role),category); router.push("/operations/money");
    } else if(type==="cash") {
      createCashRequest(String(fd.get("title")||"Cash request"),Number(fd.get("amount")||0),String(fd.get("due")||"Today"),role,String(fd.get("source")||"PETTY_CASH") as CashRequest["source"],category); router.push("/operations/money");
    } else {
      const title=String(fd.get("title")||"Exception"); const location=String(fd.get("location")||"No room / not applicable");
      addAudit("EXCEPTION",`${title} · ${locationLabel(location)} · ${detail}${fd.get("owner")?` · owner ${fd.get("owner")}`:""}${fd.get("deadline")?` · due ${fd.get("deadline")}`:""}`); router.push("/operations");
    }
    setAction(null); flash("Saved + routed");
  };
  const results=useMemo(()=>{if(!search.trim())return[];const q=search.toLowerCase();const out:{title:string;sub:string;href:string}[]=[];
    [...links,...toolLinks].forEach(([href,label])=>{if(label.toLowerCase().includes(q))out.push({title:label,sub:href.startsWith("/tools")?"Tool":"Module",href})});
    apapacho.rooms.forEach(r=>{const status=state.rooms[r.id];if(`${r.id} ${r.name} ${status}`.toLowerCase().includes(q))out.push({title:`Room ${r.id.replace("room-","")} · ${r.name}`,sub:status.replaceAll("_"," "),href:"/operations/rooms"})});
    state.tasks.forEach(t=>{if(`${t.title} ${t.owner} ${t.status}`.toLowerCase().includes(q))out.push({title:t.title,sub:`${t.owner} · ${t.status}`,href:"/app"})});
    state.guestCases.forEach(g=>{if(`${g.guest} ${g.category} ${g.detail} ${g.location||""}`.toLowerCase().includes(q))out.push({title:`${g.category} · ${g.guest}`,sub:`${g.location||""} · ${g.status}`,href:"/operations/guest-care"})});
    state.payments.forEach(p=>{if(`${p.id} ${p.vendor} ${p.purpose} ${p.category?.level1||""} ${p.category?.level2||""} ${p.category?.level3||""}`.toLowerCase().includes(q))out.push({title:`${p.id} · ${p.vendor}`,sub:p.status,href:"/operations/money"})});
    state.standardAudits.forEach(a=>{if(`${a.area} ${a.finding||""}`.toLowerCase().includes(q))out.push({title:a.area,sub:`Audit · ${a.status}`,href:"/operations/standards"})}); return out.slice(0,12)},[search,state]);

  const locationSelect=<select name="location" defaultValue="No room / not applicable"><optgroup label="House areas">{commonLocations.map(x=><option key={x} value={x}>{x}</option>)}</optgroup><optgroup label="Rooms">{roomOptions.map(r=><option key={r.value} value={r.value}>{r.label}</option>)}</optgroup></select>;

  return <div className="app-shell">
    <aside className="sidebar"><div className="sidehead"><div className="brandline"><span className="mark"/>HOUSE OS</div><span className="build">L3.11 · MONEY CONTROL</span></div><div className="navlabel">Operate</div><nav>{links.slice(0,10).map(([href,label,n])=><Link key={href} href={href} className={navActive(href)?"active":""}><span>{label}</span><small>{n}</small></Link>)}</nav><div className="navlabel">Owner</div><nav>{links.slice(10,12).map(([href,label,n])=><Link key={href} href={href} className={navActive(href)?"active":""}><span>{label}</span><small>{n}</small></Link>)}</nav><div className="navlabel">System memory</div><nav>{links.slice(12).map(([href,label,n])=><Link key={href} href={href} className={navActive(href)?"active":""}><span>{label}</span><small>{n}</small></Link>)}</nav><div className="navlabel">Tools</div><nav>{toolLinks.map(([href,label,n])=><Link key={href} href={href} className={navActive(href)?"active":""}><span>{label}</span><small>{n}</small></Link>)}</nav><div className="sidebottom"><div className="avatar">{role.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><b>{role==="Owner"?"Owner view":"Prototype operator"}</b><span>{role} view</span></div></div></aside>
    <main className="main"><header className="topbar"><div className="property"><i/><div><b>{apapacho.name}</b><span>Centro Histórico · CDMX · {apapacho.bedCount} beds · {apapacho.privateRoomCount} private rooms</span></div></div><div className="topactions"><button className="btn simtop" onClick={()=>router.push("/operations/simulation")}><span className="pulse"/> SIM <b>{clock(state.simulation.minute)}</b></button><select className="role-select" value={role} onChange={e=>changeRole(e.target.value as UiRole)}>{roles.map(r=><option key={r}>{r}</option>)}</select><button className="btn" onClick={()=>router.push("/tools")}>Tools</button><button className="btn" onClick={()=>setAction("search")}>⌘ Search</button><button className="btn" onClick={()=>setAction("cash")}>+ Cash</button><button className="btn" onClick={()=>setAction("payment")}>+ Payment</button><button className="btn" onClick={()=>setAction("request")}>+ Request</button><button className="btn primary" onClick={()=>setAction("guest")}>+ Guest issue</button><button className="btn" onClick={()=>setAction("exception")}>+ Exception</button></div></header>{children}</main>
    {action&&<div className="action-scrim" onMouseDown={()=>setAction(null)}><section className="action-drawer" onMouseDown={e=>e.stopPropagation()}><div className="drawerhead"><div><div className="eyebrow">House OS quick action</div><h2>{action==="search"?"Find anything in the house.":action==="cash"?"Cash request":action==="payment"?"Payment request":action==="request"?"Guest request":action==="guest"?"Log guest issue":"Report exception"}</h2></div><button className="close" onClick={()=>setAction(null)}>×</button></div>
      {action==="search"?<><div className="field"><label>Search</label><input autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="wifi, El Popcorn, payment, bathroom, schedule…"/></div><div className="search-results">{results.length?results.map((r,i)=><button key={`${r.href}-${i}`} onClick={()=>{setAction(null);router.push(r.href)}}><b>{r.title}</b><span>{r.sub}</span></button>):<p className="policy">Search spans modules, tools, named rooms, tasks, guest cases, payments and standards.</p>}</div></>:<form onSubmit={e=>submit(e,action as Exclude<ActionType,"search"|null>)}>
      {action==="cash"&&<><div className="field"><label>Purpose</label><input name="title" required placeholder="What is the cash for?"/></div><div className="formgrid"><div className="field"><label>Amount MXN</label><input name="amount" type="number" min="0" required/></div><div className="field"><label>Cash source</label><select name="source" defaultValue="PETTY_CASH">{cashSources.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div></div><ExpenseCategoryFields/><div className="field"><label>Due</label><input name="due" placeholder="Today 18:00"/></div></>}
      {action==="payment"&&<><div className="field"><label>Vendor / payee</label><input name="title" required/></div><div className="formgrid"><div className="field"><label>Amount MXN</label><input name="amount" type="number" min="0" required/></div><div className="field"><label>Owner</label><select name="owner" defaultValue={role}>{Array.from(new Set([role,...ownerOptions])).map(x=><option key={x}>{x}</option>)}</select></div></div><ExpenseCategoryFields/><div className="field"><label>Due</label><input name="due" placeholder="Today"/></div></>}
      {action==="request"&&<><div className="field"><label>Guest / reservation</label><input name="guest" placeholder="Ana · reservation 1234"/></div><div className="field"><label>Location</label>{locationSelect}</div><div className="field"><label>Request</label><input name="title" required/></div></>}
      {action==="guest"&&<><div className="field"><label>Guest / reservation</label><input name="guest" placeholder="Ana · reservation 1234"/></div><div className="field"><label>Location / room</label>{locationSelect}</div><div className="formgrid"><div className="field"><label>Category</label><select name="category" defaultValue="Wi-Fi"><option>Wi-Fi</option><option>Cleanliness</option><option>Maintenance</option><option>Noise</option><option>Payment</option><option>Bed Bugs</option><option>Safety</option><option>Guest behavior</option><option>Other</option></select></div><div className="field"><label>Severity</label><select name="severity" defaultValue="medium"><option>low</option><option>medium</option><option>high</option><option>critical</option></select></div></div></>}
      {action==="exception"&&<><div className="field"><label>Exception</label><input name="title" required/></div><div className="field"><label>Location / room</label>{locationSelect}</div><div className="formgrid"><div className="field"><label>Owner</label><select name="owner" defaultValue="General Manager">{ownerOptions.map(x=><option key={x}>{x}</option>)}</select></div><div className="field"><label>Deadline</label><input name="deadline" placeholder="Today 18:00"/></div></div></>}
      <div className="field"><label>Observable facts / detail</label><textarea name="detail" required/></div><div className="actions"><button type="button" className="btn" onClick={()=>setAction(null)}>Cancel</button><button className="btn primary" type="submit">Save + route</button></div></form>}
    </section></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}
