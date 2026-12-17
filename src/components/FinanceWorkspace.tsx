"use client";
import {useEffect,useRef,useState} from "react";
import type {FinancialPeriodTargetRow} from "@/domain/financial-period";
import type {CloudbedsManagementView} from "@/server/cloudbeds-management";

type Comparison={
  ok:true;
  actual:{currency:string;completeness:string;date?:string;startDate?:string;endDate?:string;asOf?:string};
  targets?:FinancialPeriodTargetRow[];
  rows?:FinancialPeriodTargetRow[];
};

export function RevenueCheck({date,monthly=false}:{date:string;monthly?:boolean}){
  const [model,setModel]=useState<Comparison|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const start=date.slice(0,8)+"01";
  const label=monthly?"Month to date":"Today";
  const load=async()=>{
    if(busy)return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setFailed(false);setModel(null);
    try{
      const url=monthly?"/api/reports/financial-period?startDate="+start+"&endDate="+date:
        "/api/reports/financial-targets?date="+date;
      const response=await fetch(url,{cache:"no-store",signal:controller.signal});
      if(!response.ok)throw Error();
      const data:Comparison=await response.json();
      const fact=data.actual;
      if(!data.ok||!fact?.currency||!fact.completeness||
        (monthly?fact.startDate!==start||fact.endDate!==date:fact.date!==date)||
        !(monthly?data.targets:data.rows)?.some(row=>row.key==="houseRevenue"))throw Error();
      if(!controller.signal.aborted)setModel(data);
    }catch{if(!controller.signal.aborted)setFailed(true)}
    finally{if(!controller.signal.aborted)setBusy(false)}
  };
  const rows=monthly?model?.targets:model?.rows;
  const format=(n:number|null)=>n==null?"N/A":new Intl.NumberFormat("es-MX",{style:"currency",currency:model?.actual.currency||"MXN",maximumFractionDigits:2}).format(n);
  return <section className="fw-check" aria-label={label+" target comparison"}>
    <div className="fw-row">
      <div><h3>{label} vs target</h3><span>{monthly?start+" – ":""}{date} · House revenue includes rooms and Parrot bar sales.</span></div>
      <button className="btn" type="button" onClick={load} disabled={busy}>{busy?"Loading…":failed?"Retry comparison":model?"Refresh comparison":monthly?"Compare month to date":"Compare today"}</button>
    </div>
    {failed&&<p role="alert">This comparison could not be loaded. Check financial report access or try again.</p>}
    {model&&<div role="status">
      <p className="fw-note">{model.actual.completeness} · Includes today’s provisional figures{model.actual.asOf?" · As of "+new Date(model.actual.asOf).toLocaleString("en-US",{timeZone:"America/Mexico_City"})+" CDMX":""}</p>
      {rows?.filter(row=>row.key==="houseRevenue"||row.key==="roomRevenue").map(row=>{
        const gap=row.actual!=null&&row.target!=null&&model.actual.completeness==="COMPLETE"?Math.round((row.actual-row.target)*100)/100:null;
        return <div key={row.key} className="fw-comparison">
          <div><b>{row.label}</b><small>{row.targetRule}</small></div>
          <div>Actual <b>{format(row.actual)}</b></div><div>Target <b>{format(row.target)}</b></div>
          <div data-result={gap===null?undefined:gap<0?"below":"met"}>{gap===null?"Comparison unavailable":gap===0?"At target":format(Math.abs(gap))+(gap<0?" below target":" above target")}</div>
        </div>
      })}
    </div>}
  </section>;
}

export function OwnerBrief({view,stale}:{view:CloudbedsManagementView|null;stale:boolean}){
  const mtd=view?.monthToDate;
  const balance=view?.business?.balances;
  const cash=(v:number|null|undefined,currency=view?.currency||"MXN")=>v==null?"N/A":
    new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(v);
  const due=balance?.arrivalOutstanding;
  const next=view?.tomorrow;
  return <section className="fw-summary" aria-label="Owner summary">
    <div className="fw-row"><h2>Financial snapshot</h2><span>{stale?(view?"LAST CONFIRMED":"UNAVAILABLE"):view?view.today.date+" · "+view.today.status+" · "+view.currency:"Loading…"}</span></div>
    <div className="fw-metrics">
      <div><span>Room revenue · MTD</span><strong>{cash(mtd?.roomRevenue)}</strong></div>
      <div><span>Cloudbeds total · MTD</span><strong>{cash(mtd?.totalRevenue)}</strong></div>
      <div><span>Due on today’s arrivals</span><strong>{cash(due,balance?.currency||view?.currency)}</strong></div>
      <div><span>Tomorrow · booked occupancy</span><strong>{next?.occupancyPct==null?"N/A":next.occupancyPct.toFixed(2)+"%"}</strong></div>
    </div>
    {view&&<div className="fw-brief">
      <span>{due==null?"Arrival balances unavailable.":due>0?"Review today’s unpaid arrival balances.":"No positive arrival balance reported."} {balance?.status&&balance.status!=="LIVE"?balance.status:""}</span>
      <span>{next?.arrivals==null?"Tomorrow’s arrivals unavailable.":next.arrivals+(next.arrivals===1?" arrival":" arrivals")+" expected tomorrow."}</span>
    </div>}
  </section>;
}
