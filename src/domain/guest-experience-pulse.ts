import type {ThreeSOverview} from '@/server/three-s-read';
import {MANUAL_PREFIX} from './manual-signals';
import {restrictManualSignalDetails} from './manual-signal-visibility';

export type GuestReputationPulse={
  ok:true;
  hostelworld:null|{rating:number;scale:number;reviewCount:number;asOf:string;sourceStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE"};
  hostelworldStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";
  hostelworldReadState:"AVAILABLE"|"NO_SNAPSHOT"|"UNAVAILABLE";
  reviewCountChange:ReviewCountChange;
};
export type ReviewCountChange={state:"AVAILABLE";net:number;fromDate:string;toDate:string}|{state:"NO_BASELINE"|"UNAVAILABLE";net:null;fromDate:null;toDate:string|null};
type CountSnapshot={reviewCount:number;observedDate:string};
const validCountSnapshot=(snapshot:CountSnapshot|null|undefined):snapshot is CountSnapshot=>Boolean(snapshot&&Number.isSafeInteger(snapshot.reviewCount)&&snapshot.reviewCount>=0&&/^\d{4}-\d{2}-\d{2}$/.test(snapshot.observedDate)&&Number.isFinite(Date.parse(`${snapshot.observedDate}T12:00:00Z`))&&new Date(`${snapshot.observedDate}T12:00:00Z`).toISOString().slice(0,10)===snapshot.observedDate);
/** An aggregate difference is a net count change, never an individual review feed. */
export function compareReviewCounts(latest:CountSnapshot|null|undefined,previous:CountSnapshot|null|undefined):ReviewCountChange{
  if(!validCountSnapshot(latest))return{state:"UNAVAILABLE",net:null,fromDate:null,toDate:null};
  if(!validCountSnapshot(previous)||previous.observedDate>=latest.observedDate)return{state:"NO_BASELINE",net:null,fromDate:null,toDate:latest.observedDate};
  return{state:"AVAILABLE",net:latest.reviewCount-previous.reviewCount,fromDate:previous.observedDate,toDate:latest.observedDate};
}
export type GuestSignalSummary={title:string;severity:string;status:string;standardLabel?:string|null;responsibleFunction?:string|null;href?:string;category?:string;description?:string};
export type GuestSignalsPulse={
  ok:true;
  signals:{sourceStatus:"CURRENT"|"UNAVAILABLE";active:number|null;attention:number|null;strongest:null|{title:string;severity:string;status:string;standardLabel?:string|null};items?:GuestSignalSummary[]};
};

// Control-approved display copy for these exact title/Standard pairs. Keep it behind
// the existing management boundary, never in the public client bundle or raw evidence.
function reportedProblem(title:string,standardKey:string|undefined):Pick<GuestSignalSummary,'category'|'description'>{
  if(standardKey==='guest_activity_value_pricing_transparency'&&title==='Reported poor value and inconsistent activity pricing')return{category:'Activity value',description:'Guest reports overpriced activities and tours, and inconsistent pricing for club outings.'};
  if(standardKey==='guest_human_welcome'&&title==='Reported poor reception service')return{category:'Reception service',description:'Guest reported poor reception service.'};
  return{};
}

/** Overview receives an allowlisted summary, never the raw manual record or source. */
export function projectGuestSignals(model:ThreeSOverview,manualDetails=false):GuestSignalsPulse['signals']{
  const severity={INFO:1,WATCH:2,ATTENTION:3,CRITICAL:4};
  const stamp=(value:string)=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
  const active=model.signals.filter(s=>s.domain==='GUEST_EXPERIENCE'&&(s.status==='WATCHING'||s.status==='ACTIVE'));
  // Severity first; status, actual time and immutable ID make equal-priority selection deterministic.
  const ordered=[...active].sort((a,b)=>severity[b.severity]-severity[a.severity]||Number(b.status==='ACTIVE')-Number(a.status==='ACTIVE')||stamp(b.detected_at)-stamp(a.detected_at)||a.id.localeCompare(b.id));
  const safe=restrictManualSignalDetails({...model,signals:ordered},manualDetails).signals;
  const items:GuestSignalSummary[]=ordered.map((selected,index)=>{
    const manual=selected.signal_key.startsWith(MANUAL_PREFIX)||selected.metrics_json.manual!==undefined;
    const standard=model.standards.find(s=>s.id===selected.standard_id&&s.domain===selected.domain);
    const base={title:safe[index].title,severity:safe[index].severity,status:safe[index].status};
    if(manual&&!manualDetails)return base;
    const metadata=selected.metrics_json.manual;
    const responsible=metadata&&typeof metadata==='object'&&'responsibleFunction' in metadata&&typeof metadata.responsibleFunction==='string'?metadata.responsibleFunction:standard?.owner_function||null;
    return {...base,...(manual?{standardLabel:standard?.title.replace(/\b[a-z]/g,c=>c.toUpperCase())||null,...reportedProblem(selected.title,standard?.standard_key)}:{}),responsibleFunction:responsible,
      href:manual?'/operations/signals?signal='+encodeURIComponent(selected.id):'/operations/signals#signal-'+encodeURIComponent(selected.id)};
  });
  const first=items[0];
  return {sourceStatus:'CURRENT',active:active.length,attention:active.filter(s=>s.severity==='ATTENTION'||s.severity==='CRITICAL').length,
    strongest:first?{title:first.title,severity:first.severity,status:first.status,...('standardLabel' in first?{standardLabel:first.standardLabel}:{})}:null,items};
}
