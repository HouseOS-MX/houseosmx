"use client";
import {useCallback,useEffect,useState} from "react";
import {useStaffDraft} from "@/lib/use-staff-draft";
import type {DailyFinancialFact} from "@/domain/financial";
import type {FinancialTargetConfig} from "@/domain/financial-targets";
import {accommodationMoney,accommodationStatus} from "@/components/AccommodationPerformance";
import {RevenueCheck} from "@/components/FinanceWorkspace";

type Row={key:string;label:string;actual:number|null;lastYear:number|null;changePct:number|null;target:number|null;targetRule:string;kind:"money"|"percent"};
type Payload={ok:true;date:string;lastYearDate:string;actual:DailyFinancialFact;lastYear:DailyFinancialFact;config:FinancialTargetConfig;rows:Row[];pace:{daily:number|null;weekly:number|null;monthly:number|null;dailyDerived:boolean;weeklyDerived:boolean;investmentMonthlyContribution:number|null};revision:number};
const money=(value:number|null,currency="MXN")=>value==null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const pct=(value:number|null)=>value==null?"—":`${value.toFixed(1)}%`;
const metric=(row:Row,value:number|null,currency:string)=>row.key.startsWith("dorm")||row.key.startsWith("private")?value==null?"N/A":row.kind==="percent"?`${value.toFixed(2)}%`:accommodationMoney(value,currency):row.kind==="percent"?pct(value):money(value,currency);
const num=(value:number|null)=>value==null?"":String(value);
export default function FinancialTargetsPanel({date}:{date:string}){
 const recovery=useStaffDraft("financial-targets:"+date);
 const [data,setData]=useState<Payload|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[baseDraft,setDraft]=useState<FinancialTargetConfig|null>(null);
 const draft=baseDraft?{...baseDraft,...Object.fromEntries(Object.keys(baseDraft).filter(key=>Object.hasOwn(recovery.fields,key)).map(key=>[key,recovery.fields[key]===""?null:Number(recovery.fields[key])]))}:null;
 const load=useCallback(async()=>{setLoading(true);setError("");try{const response=await fetch(`/api/reports/financial-targets?date=${encodeURIComponent(date)}`,{cache:"no-store"});const body=await response.json() as Payload&{error?:string};if(!response.ok||!body.ok)throw new Error(body.error||"Financial targets unavailable.");setData(body);setDraft(body.config);}catch(e){setError(e instanceof Error?e.message:"Financial targets unavailable.");setData(null)}finally{setLoading(false)}},[date]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{if(editing||saving)return;const timer=window.setInterval(()=>void load(),60000);return()=>window.clearInterval(timer)},[load,editing,saving]);
 const set=(key:keyof FinancialTargetConfig,value:string)=>recovery.update({[key]:value,revision:recovery.fields.revision||String(data?.revision||0)});
 const save=async()=>{if(!draft)return;setSaving(true);setError("");try{const response=await fetch("/api/reports/financial-targets",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({config:draft,expectedRevision:Number(recovery.fields.revision??data?.revision??0)})});const body=await response.json() as {ok?:boolean;error?:string};if(!response.ok||!body.ok)throw new Error(body.error||"Could not save targets.");recovery.clear();setEditing(false);await load();}catch(e){setError(e instanceof Error?e.message:"Could not save targets.")}finally{setSaving(false)}};
 return <section className="card tool-full fw-targets" id="targets">
  {recovery.error&&<p role="alert">{recovery.error}</p>}{error&&<p className="policy"><b>TARGETS:</b> {error}</p>}
  {data&&<RevenueCheck key={date+":"+data.revision} date={date} monthly/>}
  <div className="cardhead"><h3>Financial targets</h3><span>{loading?"Loading…":"Daily · "+date}</span></div>
  <p className="fw-note">Today compared with the same date last year. Dorm and private targets require matching category data. House revenue combines room and bar sales.</p>
  {data&&<><div className="fw-target-table">
   <div className="fw-labels" aria-hidden="true"><span>Measure</span><span>Today</span><span>Last year</span><span>Change</span><span>Target</span></div>
   {data.rows.map(row=><div className="pl-row311" key={row.key}>
     <span>{row.label}</span><b>{metric(row,row.actual,data.actual.currency)}</b>
     <em><span className="fw-for-mobile">LY </span>{metric(row,row.lastYear,data.actual.currency)}</em>
     <em><span className="fw-for-mobile">Change </span>{row.changePct==null?"—":(row.changePct>=0?"+":"")+row.changePct.toFixed(1)+"%"}</em>
     <em><span className="fw-for-mobile">target </span>{metric(row,row.target,data.actual.currency)}<small>{row.targetRule}</small></em>
   </div>)}</div>
   {data.actual.accommodation&&<p className="policy">Cloudbeds category source: {accommodationStatus(data.actual.accommodation)} · source as of {data.actual.accommodation.asOf??"unconfirmed"}. {data.actual.accommodation.freshness==="UNAVAILABLE"?"N/A · source unavailable.":"Today remains provisional while the service day is open."}</p>}
   <div className="forecast-big311" style={{marginTop:12}}><div><span>Daily House revenue target</span><b>{money(data.pace.daily,data.actual.currency)}</b><small>{data.pace.dailyDerived?"derived from monthly target":"configured target"}</small></div><div><span>Weekly House revenue target</span><b>{money(data.pace.weekly,data.actual.currency)}</b><small>{data.pace.weeklyDerived?"derived from monthly target":"configured target"}</small></div><div><span>Monthly House revenue target</span><b>{money(data.pace.monthly,data.actual.currency)}</b><small>management target</small></div><div><span>Investment recovery contribution</span><b>{money(data.pace.investmentMonthlyContribution,data.actual.currency)}</b><small>investment ÷ recovery months; not presented as profit</small></div></div>
   <div className="actions" style={{marginTop:12}}><button className="btn" type="button" onClick={()=>setEditing(value=>!value)}>{editing?"Close target settings":"Edit targets"}</button></div>
   {editing&&draft&&<div className="builder-section"><h4>Target policy</h4><div className="formgrid"><label><span className="eyebrow">ABR / ADR uplift vs category LY %</span><input type="number" step="0.1" value={draft.adrUpliftPct} onChange={e=>set("adrUpliftPct",e.target.value)}/></label><label><span className="eyebrow">RevPAB / RevPAR uplift vs category LY %</span><input type="number" step="0.1" value={draft.revparUpliftPct} onChange={e=>set("revparUpliftPct",e.target.value)}/></label><label><span className="eyebrow">Occupancy uplift · points</span><input type="number" step="0.1" value={draft.occupancyUpliftPts} onChange={e=>set("occupancyUpliftPts",e.target.value)}/></label><label><span className="eyebrow">Room revenue uplift vs LY %</span><input type="number" step="0.1" value={draft.roomRevenueUpliftPct} onChange={e=>set("roomRevenueUpliftPct",e.target.value)}/></label><label><span className="eyebrow">House revenue uplift vs LY %</span><input type="number" step="0.1" value={draft.houseRevenueUpliftPct} onChange={e=>set("houseRevenueUpliftPct",e.target.value)}/></label><label><span className="eyebrow">Daily House revenue target</span><input type="number" min="0" value={num(draft.dailyHouseRevenueTarget)} onChange={e=>set("dailyHouseRevenueTarget",e.target.value)}/></label><label><span className="eyebrow">Weekly House revenue target</span><input type="number" min="0" value={num(draft.weeklyHouseRevenueTarget)} onChange={e=>set("weeklyHouseRevenueTarget",e.target.value)}/></label><label><span className="eyebrow">Monthly House revenue target</span><input type="number" min="0" value={num(draft.monthlyHouseRevenueTarget)} onChange={e=>set("monthlyHouseRevenueTarget",e.target.value)}/></label><label><span className="eyebrow">Investment to recover</span><input type="number" min="0" value={num(draft.investmentToRecover)} onChange={e=>set("investmentToRecover",e.target.value)}/></label><label><span className="eyebrow">Recovery months</span><input type="number" min="1" value={num(draft.investmentRecoveryMonths)} onChange={e=>set("investmentRecoveryMonths",e.target.value)}/></label></div><div className="actions"><button className="btn primary" type="button" disabled={saving} onClick={save}>{saving?"Saving…":"Save target policy"}</button></div></div>}
  </>}
 </section>;
}
