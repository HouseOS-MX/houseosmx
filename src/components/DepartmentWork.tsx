"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {DepartmentWorkItem} from "@/app/api/department-work/route";

export function DepartmentWork({department,refreshToken=0}:{department:"Bar"|"Cleaning"|"Front Desk"|"Night"|"Maintenance";refreshToken?:number}){
 const mounted=useRef(false);
 const [items,setItems]=useState<DepartmentWorkItem[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[inspection,setInspection]=useState<Record<string,string>>({});
 const load=useCallback(async()=>{const response=await fetch(`/api/department-work?department=${encodeURIComponent(department)}`,{cache:"no-store"}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Department work unavailable.");if(mounted.current){setItems(body.items);setLoaded(true);setError("");}},[department]);
 useEffect(()=>{let active=true;mounted.current=true;const refresh=()=>{if(active)void load().catch(error=>{if(active)setError(error instanceof Error?error.message:"Department work unavailable.");});};refresh();const timer=setInterval(refresh,30000);return()=>{active=false;mounted.current=false;clearInterval(timer);};},[load,refreshToken]);
 const command=async(item:DepartmentWorkItem,status:string)=>{
  if(busy)return;setBusy(true);setError("");
  try{const resolution=item.kind==="BAR_ISSUE",response=await fetch(resolution?"/api/bar/issues":"/api/department-work",{method:resolution?"POST":"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(resolution?{action:"RESOLVE",id:item.id,detail:inspection[item.id]}:{department,planId:item.planId,workId:item.workId,expectedStatus:item.status,status})}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Work status was not saved.");await load();}
  catch(error){setError(error instanceof Error?error.message:"Work status was not saved.");}finally{setBusy(false);}
 };
 return <section className="card" style={{gridColumn:"1 / -1",minWidth:0}}><div className="cardhead"><h3>{department} work and follow-up</h3><span>{items.filter(item=>item.status!=="DONE"&&item.status!=="VERIFIED").length} OPEN</span></div>
  {error&&<p className="policy" role="alert">{error}</p>}
  {!loaded&&!error&&<p>Reading published work…</p>}
  {loaded&&!items.length&&<p>No published department work or active issue is recorded in the available sources.</p>}
  {items.map(item=><article key={`${item.kind}:${item.id}`} style={{borderTop:"1px solid var(--line)",paddingTop:10,marginTop:10}}><b>{item.title}</b><p>{item.outcome}</p><p className="policy">{item.status} · Owner: {item.owner} · Due: {item.deadline?new Date(item.deadline).toLocaleString("en-US",{timeZone:"America/Mexico_City"})+" Mexico City":"Not defined"}<br/>{item.note}</p>
   {item.canExecute&&<div className="actions">{["OPEN","BLOCKED","DONE"].filter(status=>status!==item.status).map(status=><button className="btn" key={status} disabled={busy} onClick={()=>void command(item,status)}>{status==="DONE"?"Record completion":status==="BLOCKED"?"Record blocker":"Reopen work"}</button>)}</div>}
   {item.canResolve&&<div className="field"><label>Resolution / inspection result<input value={inspection[item.id]||""} onChange={event=>setInspection(current=>({...current,[item.id]:event.target.value}))}/></label><button className="btn" disabled={busy||!inspection[item.id]?.trim()} onClick={()=>void command(item,"RESOLVED")}>Record resolved issue</button></div>}
  </article>)}
 </section>;
}
