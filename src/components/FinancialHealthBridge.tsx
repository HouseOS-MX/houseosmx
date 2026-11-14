"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';

type State="ON_TARGET"|"AHEAD"|"BEHIND"|"NOT_CONFIGURED"|"UNAVAILABLE";
type PrivateRule={daysBefore:number;maxBookedPct:number;priceChangePct:number};
type Policy={
  schemaVersion:1;status:"DRAFT"|"PUBLISHED";title:string;currency:string;updatedAt:string;updatedBy:string;
  financial:{monthlyBedRevenueFloor:number|null;bedRevenueYoYGrowthPct:number|null;paceModel:"PRIOR_YEAR_MTD_SHAPE"|"EVEN";dailyRevenueTarget:number|null;weeklyRevenueTarget:number|null;monthlyRevenueTarget:number|null;adrYoYGrowthPct:number|null;revparYoYGrowthPct:number|null;revenueYoYGrowthPct:number|null;investmentPayback:{enabled:boolean;investmentAmount:number|null;repaidToDate:number|null;targetDate:string|null}};
  demand:{enabled:boolean;lookaheadDays:number;pickupAlertUnits:number|null;pickupAlertPctPoints:number|null;highSeasonOccupancyPct:number|null;lowSeasonOccupancyPct:number|null;privateRoomPricingEnabled:boolean;privateRoomRules:PrivateRule[]};
};
type Growth={id:string;label:string;actual:number|null;priorYear:number|null;growthPct:number|null;targetGrowthPct:number|null;state:State;note:string};
type Target={id:string;label:string;actual:number|null;target:number|null;variance:number|null;variancePct:number|null;state:State;unit:"MONEY"|"PERCENT";note:string};
type RecoveryDay={date:string;bookedUnits:number;occupancyPct:number|null;estimatedBookedRevenue:number|null;requiredAverageRevenue:number|null;recoveryStrength:"STRONG"|"HELPFUL"|"LIGHT"|"UNAVAILABLE"};
type BedHealth={period:string;currency:string;floor:number|null;priorYearFullMonth:number|null;growthPct:number|null;growthTarget:number|null;governingTarget:number|null;governingReason:"FLOOR"|"GROWTH"|"BOTH"|"NOT_CONFIGURED";actualMTD:number|null;priorYearMTD:number|null;historicalProgressPct:number|null;paceModel:"PRIOR_YEAR_MTD_SHAPE"|"EVEN";expectedByToday:number|null;paceVariance:number|null;paceVariancePct:number|null;paceState:State;remainingToFloor:number|null;remainingToTarget:number|null;daysRemainingIncludingToday:number;requiredPerRemainingDay:number|null;referenceAdr:number|null;paceForecast:number|null;next14BookedRevenueEstimate:number|null;expectedFutureRevenueAtPace:number|null;actionableGapAtForecast:number|null;floorGapAtForecast:number|null;forecastState:State;assessment:string;assessmentLabel:string;recoveryDays:RecoveryDay[];forecastMethod:string;historicalMethod:string;diamoStatus:"NOT_CONNECTED"};
type PrivateDay={date:string;daysOut:number;bookedRooms:number;capacity:number;bookedPct:number;unknownAssignments:number;recommendation:null|{checkpointDaysBefore:number;thresholdPct:number;priceChangePct:number;reason:string}};
type Model={freshness?:{state:"CURRENT"|"LAST_CONFIRMED";confirmedAt:string;ageMs:number};ok:true;asOf:string;date:string;policy:Policy;policyRevision:number;policyActive:boolean;policyErrors:string[];bedHealth:BedHealth;financial:{currency:string;targets:Target[];growth:Growth[];investment:{enabled:boolean;investmentAmount:number|null;repaidToDate:number|null;remaining:number|null;progressPct:number|null;targetDate:string|null;requiredPerDay:number|null}};demand:{forwardDays:number;averageOccupancyNext14:number|null;seasonSignal:string;pickup:Array<{date:string;daysOut:number;pickupUnits:number;pickupPctPoints:number;alert:boolean}>;pickupAlerts:Array<{date:string;daysOut:number;pickupUnits:number;pickupPctPoints:number;alert:boolean;reason:string}>;upgradeOpportunities:Array<{date:string;fromTier:number;toTier:number;reopenBeds:number;occupancyPct:number;eligibleReservations:unknown[]}>;eventCheckpoints:Array<{eventId:string;title:string;date:string;daysUntil:number;cumulativeReleaseTargetPct:number;priceIncreasePct:number;pricingNote:string}>;privateRoomDays:PrivateDay[];privateRoomPerformance:Array<{houseRoomId:string;name:string;bookedNights:number;availableNights:number;occupancyPct:number}>;warnings:string[]};source:{actuals:string;history:string;forecast:string;demand:string;diamo:string;mutationBoundary:string}};

const money=(value:number|null,currency="MXN")=>value===null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const number=(value:number|null,digits=1)=>value===null?"—":new Intl.NumberFormat("en-US",{maximumFractionDigits:digits}).format(value);
const nullable=(value:string)=>value.trim()===""?null:Number.isFinite(Number(value))?Number(value):null;
const signedMoney=(value:number|null,currency:string)=>value===null?"—":`${value>=0?"+":"−"}${money(Math.abs(value),currency)}`;
const signedPct=(value:number|null)=>value===null?"—":`${value>=0?"+":""}${number(value)}%`;
const tone=(state:State)=>state==="AHEAD"||state==="ON_TARGET"?"var(--success, #24724d)":state==="BEHIND"?"var(--danger, #a84532)":"var(--muted, #77736b)";
const tiny:React.CSSProperties={fontSize:10,letterSpacing:".08em",textTransform:"uppercase",opacity:.62};
const card:React.CSSProperties={border:"1px solid var(--line, #c8c3b9)",borderRadius:18,background:"var(--paper, #f6f3ed)",padding:16,minWidth:0};
const grid:React.CSSProperties={display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10};
const inputStyle:React.CSSProperties={width:"100%",boxSizing:"border-box",padding:"9px 10px",marginTop:4,border:"1px solid var(--line,#c8c3b9)",borderRadius:8,background:"var(--paper,#f6f3ed)",color:"inherit"};

function assessmentTone(label:string){return label.includes("AT RISK")?"var(--danger,#a84532)":label.includes("ON TRACK")||label.includes("SAFE")?"var(--success,#24724d)":"inherit";}

export function FinancialHealthBridge(){
  const pathname=usePathname();
  const {profile,user,verification}=useAccessSession();
  const scopeAllowed=Boolean(profile&&hasPermission(profile,'OWNER_FINANCIAL_HEALTH')&&hasPropertyAccess(profile,'8335835769864192'));
  const allowed=verification==='AUTHENTICATED'&&scopeAllowed;
  const [host,setHost]=useState<HTMLElement|null>(null);

  useEffect(()=>{
    if(pathname!=="/operations/money"||!allowed){setHost(null);return;}
    let mounted=true,frame=0;
    // The Money page owns this slot only while Revenue strategy is selected.
    // A global anchor after the tab bar pushed every other section below it.
    const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(mounted)setHost(document.querySelector<HTMLElement>("[data-financial-health-v2-host]"));});};
    locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});
    return()=>{mounted=false;cancelAnimationFrame(frame);observer.disconnect();};
  },[pathname,allowed]);

  // The only display host belongs to Money's selected Revenue strategy tab.
  // Hidden/global mounting must not start its expensive financial source work.
  // AccessGate retains this same-identity editor during a transport-only pause.
  // Definitive sign-out, denied permissions and changed security scope clear it.
  if(pathname!=="/operations/money"||!scopeAllowed||verification==='CONFIRMED_UNAUTHENTICATED')return null;
  return <FinancialHealthWorkspace key={clientSecurityIdentity(user,profile)} host={allowed?host:null}/>;
}

function FinancialHealthWorkspace({host}:{host:HTMLElement|null}){
  const [model,setModel]=useState<Model|null>(null);
  const [editor,setEditor]=useState<{draft:Policy;baseline:Policy;revision:number}|null>(null);
  const draft=editor?.draft??null;
  const setDraft=(next:Policy)=>setEditor(current=>current?{...current,draft:next}:null);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const [open,setOpen]=useState(false);
  const [readState,setReadState]=useState<'IDLE'|'REFRESHING'|'CONFIRMED'|'FAILED'>('IDLE');
  const [saveReadbackPending,setSaveReadbackPending]=useState(false);
  const readable=useRef(Boolean(host)),readController=useRef<AbortController|null>(null);
  readable.current=Boolean(host);
  const load=async()=>{
    if(!readable.current)return false;
    readController.current?.abort();const controller=new AbortController();readController.current=controller;setReadState('REFRESHING');
    try{
      const response=await fetch("/api/commercial/financial-health",{cache:"no-store",signal:controller.signal});
      const body=await response.json();if(!response.ok||body?.ok!==true)throw new Error(body?.error||"Financial Health unavailable");
      if(controller.signal.aborted||!readable.current)return false;
      setModel(body as Model);setEditor(current=>current&&JSON.stringify(current.draft)!==JSON.stringify(current.baseline)?current:{draft:body.policy,baseline:body.policy,revision:body.policyRevision});setError("");setReadState('CONFIRMED');setSaveReadbackPending(false);return true;
    }catch(e){if(!controller.signal.aborted&&readable.current){setError(e instanceof Error?e.message:"Financial Health unavailable");setReadState('FAILED')}return false;}
  };
  useEffect(()=>{
    readable.current=Boolean(host);if(!host){setReadState('IDLE');return;}
    void load();const timer=window.setInterval(()=>void load(),300_000);
    return()=>{readable.current=false;window.clearInterval(timer);readController.current?.abort();setReadState('IDLE')};
  },[host]);

  const save=async(publish:boolean)=>{if(!readable.current||!draft||!model||!editor||saving)return;setSaving(true);try{const response=await fetch("/api/commercial/financial-health",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({policy:draft,expectedRevision:editor.revision,publish})});const body=await response.json();if(!response.ok||body?.ok!==true)throw new Error(body?.error||"Could not save targets");if(body.policy&&Number.isSafeInteger(body.revision))setEditor(current=>current?{draft:JSON.stringify(current.draft)===JSON.stringify(draft)?body.policy:current.draft,baseline:body.policy,revision:body.revision}:current);setSaveReadbackPending(true);if(await load())setOpen(false);}catch(e){setError(e instanceof Error?e.message:"Could not save targets");}finally{setSaving(false);}};
  const privateSignals=useMemo(()=>model?.demand.privateRoomDays.filter(row=>row.recommendation).slice(0,6)||[],[model]);
  // Keep same-identity editor state across tabs; visibility owns I/O, not drafts.
  // The parent key/unmount still discards it on identity or authorization loss.
  if(!host)return null;

  const h=model?.bedHealth,currency=h?.currency||"MXN";
  const governingNote=h?.governingReason==="GROWTH"?`10%+ style growth ambition currently governs`:h?.governingReason==="FLOOR"?"economic floor currently governs":h?.governingReason==="BOTH"?"floor and growth target are equal":"set floor / growth target";

  return createPortal(<section style={{margin:"14px 0 18px",display:"grid",gap:12}}>
    <div style={{...card,borderWidth:2}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:14,alignItems:"flex-start",flexWrap:"wrap"}}><div><div style={tiny}>WAVE 1 · FINANCIAL TARGET ENGINE + REVENUE / DEMAND ENGINE</div><h2 style={{margin:"5px 0 4px",fontSize:25}}>Financial health</h2><p style={{margin:0,fontSize:12,opacity:.72}}>Floor → Target → Pace → Forecast → Gap → Recovery → Action</p></div><div style={{textAlign:"right"}}><b style={{fontSize:13}}>{model?.policyActive?"TARGETS ACTIVE":model?.policy.status||(readState==='FAILED'?'UNAVAILABLE':'CONNECTING')}</b><div style={{...tiny,marginTop:3}}>{h?.period||(readState==='FAILED'?'Saved source unavailable':'Loading')}</div></div></div>
      {model&&(readState!=='CONFIRMED'||model.freshness?.state==='LAST_CONFIRMED')&&<p role="status" style={tiny}>LAST CONFIRMED · {model.asOf} · {readState==='FAILED'?'Refresh unavailable':model.freshness?.state==='LAST_CONFIRMED'?'Scheduled source refresh pending':'Refreshing'}</p>}
      {saveReadbackPending&&<p role="status" style={tiny}>Save accepted · Canonical readback pending</p>}
      {error&&<div style={{marginTop:10,padding:9,border:"1px solid var(--danger,#a84532)",borderRadius:10,fontSize:11}}>{error}</div>}
    </div>

    <div style={{...card,borderWidth:2}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}><div><div style={tiny}>BED REVENUE · {h?.period?.toUpperCase()||"CURRENT MONTH"}</div><h3 style={{margin:"4px 0 2px",fontSize:20,color:h?assessmentTone(h.assessmentLabel):"inherit"}}>{h?.assessmentLabel||(readState==='FAILED'?'UNAVAILABLE':'CONNECTING')}</h3><p style={{fontSize:11,margin:0,opacity:.68}}>{model?.policyActive?governingNote:"Preview only until targets are published"}</p></div><div style={{textAlign:"right"}}><div style={tiny}>PACE</div><b style={{fontSize:18,color:h?tone(h.paceState):"inherit"}}>{h?.paceState.replaceAll("_"," ")||"—"}</b><div style={{fontSize:10,opacity:.65}}>{h?.paceVariance!==null&&h?.paceVariance!==undefined?`${signedMoney(h.paceVariance,currency)} vs expected today`:"historical pace unavailable"}</div></div></div>

      <div style={{...grid,marginTop:14}}>
        <div><div style={tiny}>ECONOMIC FLOOR</div><b style={{fontSize:24}}>{money(h?.floor??null,currency)}</b><p style={{fontSize:10,margin:"3px 0 0",opacity:.65}}>beds must make at least this much</p></div>
        <div><div style={tiny}>GOVERNING TARGET</div><b style={{fontSize:24}}>{money(h?.governingTarget??null,currency)}</b><p style={{fontSize:10,margin:"3px 0 0",opacity:.65}}>{h?.growthTarget!==null&&h?.growthTarget!==undefined?`${money(h.growthTarget,currency)} = ${number(h.growthPct)}% over LY`:"growth comparison unavailable"}</p></div>
        <div><div style={tiny}>PACE FORECAST</div><b style={{fontSize:24}}>{money(h?.paceForecast??null,currency)}</b><p style={{fontSize:10,margin:"3px 0 0",opacity:.65}}>if current pace follows historical month shape</p></div>
        <div><div style={tiny}>ACTUAL MTD</div><b style={{fontSize:24}}>{money(h?.actualMTD??null,currency)}</b><p style={{fontSize:10,margin:"3px 0 0",opacity:.65}}>expected by now {money(h?.expectedByToday??null,currency)}</p></div>
      </div>

      <div style={{...grid,marginTop:13,paddingTop:12,borderTop:"1px solid var(--line,#c8c3b9)"}}>
        <div><div style={tiny}>REMAINING TO TARGET</div><b>{money(h?.remainingToTarget??null,currency)}</b><div style={{fontSize:10,opacity:.65}}>{h?.daysRemainingIncludingToday??"—"} calendar days incl. today</div></div>
        <div><div style={tiny}>REQUIRED AVERAGE / DAY</div><b>{money(h?.requiredPerRemainingDay??null,currency)}</b><div style={{fontSize:10,opacity:.65}}>to close current target gap</div></div>
        <div><div style={tiny}>EXPECTED FUTURE AT PACE</div><b>{money(h?.expectedFutureRevenueAtPace??null,currency)}</b><div style={{fontSize:10,opacity:.65}}>historical-pace estimate, not confirmed</div></div>
        <div><div style={tiny}>ACTIONABLE FORECAST GAP</div><b style={{color:(h?.actionableGapAtForecast??0)>0?"var(--danger,#a84532)":"var(--success,#24724d)"}}>{money(h?.actionableGapAtForecast??null,currency)}</b><div style={{fontSize:10,opacity:.65}}>what normal pace is not expected to recover</div></div>
      </div>
    </div>

    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(270px,1fr))",gap:12}}>
      <div style={card}><div style={tiny}>WHY THE TARGET IS WHAT IT IS</div><h3 style={{margin:"4px 0 9px"}}>Floor vs. growth</h3><div style={{fontSize:11,lineHeight:1.65}}>Economic floor <b>{money(h?.floor??null,currency)}</b><br/>Last year same month <b>{money(h?.priorYearFullMonth??null,currency)}</b><br/>Growth ambition <b>{h?.growthPct===null||h?.growthPct===undefined?"—":`+${number(h.growthPct)}%`}</b><br/>Growth target <b>{money(h?.growthTarget??null,currency)}</b><br/><span style={{opacity:.7}}>House OS uses the higher valid number as the governing target.</span></div></div>
      <div style={card}><div style={tiny}>HISTORICAL PACE</div><h3 style={{margin:"4px 0 9px"}}>{h?.historicalProgressPct===null||h?.historicalProgressPct===undefined?"—":`${number(h.historicalProgressPct)}% of month historically earned by now`}</h3><div style={{fontSize:11,lineHeight:1.55}}>Prior-year MTD <b>{money(h?.priorYearMTD??null,currency)}</b><br/>Expected target revenue by today <b>{money(h?.expectedByToday??null,currency)}</b><br/>Current variance <b style={{color:h?tone(h.paceState):"inherit"}}>{signedMoney(h?.paceVariance??null,currency)}</b><p style={{fontSize:10,opacity:.66,margin:"7px 0 0"}}>{h?.historicalMethod||"Historical source loading"}</p></div></div>
    </div>

    <div style={card}><div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><div><div style={tiny}>RECOVERY MAP · NEXT DAYS</div><h3 style={{margin:"4px 0"}}>Where can the month balance out?</h3></div><div style={{textAlign:"right"}}><b>{money(h?.next14BookedRevenueEstimate??null,currency)}</b><div style={tiny}>next-14 booked revenue proxy</div></div></div>
      <div style={{display:"grid",gap:6,marginTop:10}}>{h?.recoveryDays?.length?h.recoveryDays.slice(0,7).map(day=><div key={day.date} style={{display:"grid",gridTemplateColumns:"minmax(88px,1fr) minmax(78px,.7fr) minmax(90px,.8fr) minmax(70px,.6fr)",gap:8,alignItems:"center",borderTop:"1px solid var(--line,#c8c3b9)",paddingTop:7,fontSize:11}}><div><b>{day.date}</b><div style={{fontSize:9,opacity:.6}}>{day.occupancyPct===null?"occ —":`${number(day.occupancyPct)}% occ`}</div></div><div>{day.bookedUnits} booked units</div><div><b>{money(day.estimatedBookedRevenue,currency)}</b><div style={{fontSize:9,opacity:.6}}>at reference ADR</div></div><div style={{fontSize:10,fontWeight:700,color:day.recoveryStrength==="STRONG"?"var(--success,#24724d)":day.recoveryStrength==="LIGHT"?"var(--danger,#a84532)":"inherit"}}>{day.recoveryStrength}</div></div>):<p style={{fontSize:11,opacity:.68}}>Forward booked-unit data unavailable.</p>}</div>
      <p style={{fontSize:10,opacity:.64,margin:"10px 0 0"}}>This is deliberately conservative: booked units × current/reference ADR. It identifies strong upcoming dates; it does not claim exact reservation revenue.</p>
    </div>

    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(270px,1fr))",gap:12}}>
      <div style={card}><div style={tiny}>YEAR OVER YEAR</div><h3 style={{margin:"4px 0 8px"}}>ADR + RevPAR + revenue</h3><div style={{display:"grid",gap:7}}>{(model?.financial.growth||[]).slice(0,5).map(row=><div key={row.id} style={{borderTop:"1px solid var(--line,#c8c3b9)",paddingTop:6}}><div style={tiny}>{row.label}</div><b>{row.growthPct===null?"—":signedPct(row.growthPct)}</b><span style={{fontSize:9,fontWeight:700,color:tone(row.state),marginLeft:8}}>{row.state.replaceAll("_"," ")}</span><div style={{fontSize:9,opacity:.6}}>target {row.targetGrowthPct===null?"—":`${row.targetGrowthPct}%`}</div></div>)}</div></div>
      <div style={card}><div style={tiny}>DEMAND SENSE</div><h3 style={{margin:"4px 0 8px"}}>{model?.demand.averageOccupancyNext14===null||model?.demand.averageOccupancyNext14===undefined?"—":`${number(model.demand.averageOccupancyNext14)}% avg occupancy · next 14`}</h3><div style={grid}><div><div style={tiny}>PICKUP ALERTS</div><b style={{fontSize:20}}>{model?.demand.pickupAlerts.length??"—"}</b></div><div><div style={tiny}>DORM UPGRADES</div><b style={{fontSize:20}}>{model?.demand.upgradeOpportunities.length??"—"}</b></div><div><div style={tiny}>SPECIAL DAYS</div><b style={{fontSize:20}}>{model?.demand.eventCheckpoints.length??"—"}</b></div><div><div style={tiny}>PRIVATE PRICE SIGNALS</div><b style={{fontSize:20}}>{privateSignals.length}</b></div></div><div style={{...tiny,marginTop:10}}>{model?.demand.seasonSignal.replaceAll("_"," ")||"SEASON SIGNAL —"}</div></div>
    </div>

    {(model?.demand.pickupAlerts.length||model?.demand.upgradeOpportunities.length||model?.demand.eventCheckpoints.length||privateSignals.length)?<div style={card}><div style={tiny}>REVENUE ACTIONS · HUMAN REVIEW REQUIRED</div><div style={{display:"grid",gap:7,marginTop:8}}>{model?.demand.pickupAlerts.slice(0,3).map(row=><div key={`pickup-${row.date}`} style={{fontSize:11}}><b>DEMAND SPIKE · {row.date}</b> — +{row.pickupUnits} bookings / +{row.pickupPctPoints} occupancy points.</div>)}{model?.demand.upgradeOpportunities.slice(0,3).map(row=><div key={`upgrade-${row.date}-${row.fromTier}`} style={{fontSize:11}}><b>UPGRADE · {row.date}</b> — {row.fromTier}→{row.toTier}; reopen {row.reopenBeds} bed{row.reopenBeds===1?"":"s"}.</div>)}{privateSignals.slice(0,3).map(row=><div key={`private-${row.date}`} style={{fontSize:11}}><b>PRIVATE ROOMS · {row.date}</b> — {row.bookedRooms}/{row.capacity} booked ({row.bookedPct}%). {row.recommendation?.priceChangePct}% price review at T-{row.recommendation?.checkpointDaysBefore}.</div>)}{model?.demand.eventCheckpoints.slice(0,3).map(row=><div key={`event-${row.eventId}`} style={{fontSize:11}}><b>{row.title} · T-{row.daysUntil}</b> — {row.cumulativeReleaseTargetPct}% target released; {row.priceIncreasePct?`+${row.priceIncreasePct}% price review`:"base-rate checkpoint"}.</div>)}</div></div>:null}

    <div style={card}><button onClick={()=>setOpen(value=>!value)} style={{border:0,background:"transparent",padding:0,font:"inherit",cursor:"pointer",width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",textAlign:"left",color:"inherit"}}><span><span style={tiny}>OWNER CONTROL</span><b style={{display:"block",marginTop:3}}>Financial targets + demand thresholds</b></span><b>{open?"−":"+"}</b></button>
      {open&&draft&&<div style={{marginTop:14,display:"grid",gap:16}}>
        <div><div style={tiny}>BED ECONOMICS</div><div style={{...grid,marginTop:7}}><label style={{fontSize:11}}>Monthly bed revenue floor<input style={inputStyle} type="number" value={draft.financial.monthlyBedRevenueFloor??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,monthlyBedRevenueFloor:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Bed revenue YoY growth %<input style={inputStyle} type="number" step="0.1" value={draft.financial.bedRevenueYoYGrowthPct??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,bedRevenueYoYGrowthPct:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Pace model<select style={inputStyle} value={draft.financial.paceModel} onChange={e=>setDraft({...draft,financial:{...draft.financial,paceModel:e.target.value as Policy["financial"]["paceModel"]}})}><option value="PRIOR_YEAR_MTD_SHAPE">Prior-year month shape</option><option value="EVEN">Even calendar pace</option></select></label></div><p style={{fontSize:10,opacity:.65}}>The governing target is the higher of the economic floor and the prior-year same-month revenue grown by the published percentage.</p></div>
        <div><div style={tiny}>OTHER FINANCIAL TARGETS</div><div style={{...grid,marginTop:7}}><label style={{fontSize:11}}>Daily total revenue<input style={inputStyle} type="number" value={draft.financial.dailyRevenueTarget??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,dailyRevenueTarget:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Weekly total revenue<input style={inputStyle} type="number" value={draft.financial.weeklyRevenueTarget??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,weeklyRevenueTarget:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Monthly total revenue<input style={inputStyle} type="number" value={draft.financial.monthlyRevenueTarget??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,monthlyRevenueTarget:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>ADR YoY growth %<input style={inputStyle} type="number" step="0.1" value={draft.financial.adrYoYGrowthPct??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,adrYoYGrowthPct:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>RevPAR YoY growth %<input style={inputStyle} type="number" step="0.1" value={draft.financial.revparYoYGrowthPct??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,revparYoYGrowthPct:nullable(e.target.value)}})}/></label></div></div>
        <div><div style={tiny}>DEMAND ALERTS</div><div style={{...grid,marginTop:7}}><label style={{fontSize:11}}>Pickup alert · bookings<input style={inputStyle} type="number" value={draft.demand.pickupAlertUnits??""} onChange={e=>setDraft({...draft,demand:{...draft.demand,pickupAlertUnits:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Pickup alert · occupancy points<input style={inputStyle} type="number" step="0.1" value={draft.demand.pickupAlertPctPoints??""} onChange={e=>setDraft({...draft,demand:{...draft.demand,pickupAlertPctPoints:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>High-season candidate %<input style={inputStyle} type="number" step="0.1" value={draft.demand.highSeasonOccupancyPct??""} onChange={e=>setDraft({...draft,demand:{...draft.demand,highSeasonOccupancyPct:nullable(e.target.value)}})}/></label><label style={{fontSize:11}}>Low-season candidate %<input style={inputStyle} type="number" step="0.1" value={draft.demand.lowSeasonOccupancyPct??""} onChange={e=>setDraft({...draft,demand:{...draft.demand,lowSeasonOccupancyPct:nullable(e.target.value)}})}/></label></div></div>
        <div><div style={tiny}>INVESTMENT PAYBACK</div><div style={{...grid,marginTop:7}}><label style={{fontSize:11}}>Investment amount<input style={inputStyle} type="number" value={draft.financial.investmentPayback.investmentAmount??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,investmentPayback:{...draft.financial.investmentPayback,investmentAmount:nullable(e.target.value)}}})}/></label><label style={{fontSize:11}}>Repaid to date<input style={inputStyle} type="number" value={draft.financial.investmentPayback.repaidToDate??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,investmentPayback:{...draft.financial.investmentPayback,repaidToDate:nullable(e.target.value)}}})}/></label><label style={{fontSize:11}}>Target payoff date<input style={inputStyle} type="date" value={draft.financial.investmentPayback.targetDate??""} onChange={e=>setDraft({...draft,financial:{...draft.financial,investmentPayback:{...draft.financial.investmentPayback,targetDate:e.target.value||null}}})}/></label></div></div>
        <div style={{display:"flex",gap:8,justifyContent:"flex-end",flexWrap:"wrap"}}><button className="btn" disabled={saving} onClick={()=>save(false)}>Save draft</button><button className="btn primary" disabled={saving} onClick={()=>save(true)}>Publish targets</button></div>
      </div>}
    </div>

    <div style={card}><div style={tiny}>FORECAST BOUNDARY</div><p style={{fontSize:10,lineHeight:1.55,margin:"6px 0 0",opacity:.7}}>{h?.forecastMethod||"Forecast method loading"} <b>Diamo is not connected yet.</b> When integrated, Diamo can enrich expected pickup, market demand and pricing forecasts; House OS will retain the owner-defined floor and target logic. {model?.source.mutationBoundary}</p></div>
    {model?.demand.warnings.length?<div style={card}><div style={tiny}>SOURCE / POLICY NOTES</div>{model.demand.warnings.slice(0,5).map((warning,index)=><p key={index} style={{fontSize:10,margin:"6px 0",opacity:.7}}>{warning}</p>)}</div>:null}
  </section>,host);
}
