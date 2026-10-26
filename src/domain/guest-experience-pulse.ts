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
export type GuestSignalsPulse={
  ok:true;
  signals:{sourceStatus:"CURRENT"|"UNAVAILABLE";active:number|null;attention:number|null;strongest:null|{title:string;severity:string;status:string;standardLabel?:string|null}};
};

/** Overview receives an allowlisted summary, never the raw manual record or source. */
export function projectGuestSignals(model:ThreeSOverview,manualDetails=false):GuestSignalsPulse['signals']{
  const severity={INFO:1,WATCH:2,ATTENTION:3,CRITICAL:4};
  const stamp=(value:string)=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
  const active=model.signals.filter(s=>s.domain==='GUEST_EXPERIENCE'&&(s.status==='WATCHING'||s.status==='ACTIVE'));
  // Severity first; status, actual time and immutable ID make equal-priority selection deterministic.
  const selected=[...active].sort((a,b)=>severity[b.severity]-severity[a.severity]||Number(b.status==='ACTIVE')-Number(a.status==='ACTIVE')||stamp(b.detected_at)-stamp(a.detected_at)||a.id.localeCompare(b.id))[0];
  const safe=selected?restrictManualSignalDetails({...model,signals:[selected]},manualDetails).signals[0]:null;
  const manual=selected&&(selected.signal_key.startsWith(MANUAL_PREFIX)||selected.metrics_json.manual!==undefined);
  const standard=selected?model.standards.find(s=>s.id===selected.standard_id&&s.domain===selected.domain):null;
  return {sourceStatus:'CURRENT',active:active.length,attention:active.filter(s=>s.severity==='ATTENTION'||s.severity==='CRITICAL').length,
    strongest:safe?{title:safe.title,severity:safe.severity,status:safe.status,...(manualDetails&&manual?{standardLabel:standard?.title.replace(/\b[a-z]/g,c=>c.toUpperCase())||null}:{})}:null};
}
