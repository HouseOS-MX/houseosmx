import {signalAge,topicKey,reviewDays} from './guest-signal-memory';
import type {ThreeSOverview,HouseSignal,HouseStandard} from '@/server/three-s-read';
import {MANUAL_PREFIX} from './manual-signals';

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
export type GuestSignalSummary={group?:number;reviewDue?:boolean;id?:string;title:string;severity:string;status:string;standardLabel?:string|null;responsibleFunction?:string|null;href?:string;category?:string;description?:string};
export type GuestSignalsPulse={
  ok:true;
  signals:{sourceStatus:"CURRENT"|"UNAVAILABLE";active:number|null;attention:number|null;strongest:null|{title:string;severity:string;status:string;standardLabel?:string|null};items?:GuestSignalSummary[]};
};

// Control-approved anonymous display copy for these exact title/Standard pairs.
// Never substitute raw summaries, sources or evidence for this copy.
export function reportedProblem(title:string,standardKey:string|undefined):Pick<GuestSignalSummary,'category'|'description'>{
  if(standardKey==='guest_activity_value_pricing_transparency'&&title==='Reported poor value and inconsistent activity pricing')return{category:'Activity value',description:'Guest reports overpriced activities and tours, and inconsistent pricing for club outings.'};
  if(standardKey==='guest_human_welcome'&&title==='Reported poor reception service')return{category:'Reception service',description:'Guest reported poor reception service.'};
  return{};
}

export type OperationalGuestSignal=Pick<HouseSignal,'id'|'signal_key'|'detected_at'|'updated_at'|'domain'|'title'|'severity'|'status'|'standard_id'|'metrics_json'>;
export type OperationalGuestStandard=Pick<HouseStandard,'id'|'standard_key'|'domain'|'title'|'owner_function'>;
type OperationalSignalModel={signals:readonly OperationalGuestSignal[];standards:readonly OperationalGuestStandard[]};

/** Shared operational copy; detail navigation is independent of information visibility. */
function projectSignals(model:OperationalSignalModel,operationalSummaries:boolean,canReadDetails:boolean):GuestSignalsPulse['signals']{
  const severity={INFO:1,WATCH:2,ATTENTION:3,CRITICAL:4};
  const stamp=(value:string)=>Number.isFinite(Date.parse(value))?Date.parse(value):0;
  const active=model.signals.filter(s=>s.domain==='GUEST_EXPERIENCE'&&(s.status==='WATCHING'||s.status==='ACTIVE'));
  // Severity first; status, actual time and immutable ID make equal-priority selection deterministic.
  const ordered=[...active].sort((a,b)=>severity[b.severity]-severity[a.severity]||Number(b.status==='ACTIVE')-Number(a.status==='ACTIVE')||stamp(b.detected_at)-stamp(a.detected_at)||a.id.localeCompare(b.id));
  const project=(selected:OperationalGuestSignal):GuestSignalSummary=>{
    const manual=selected.signal_key.startsWith(MANUAL_PREFIX)||selected.metrics_json.manual!==undefined;
    const standard=model.standards.find(s=>s.id===selected.standard_id&&s.domain===selected.domain);
    const base={title:manual&&!operationalSummaries?'Management review required':selected.title,severity:selected.severity,status:selected.status};
    if(manual&&!operationalSummaries)return base;
    const metadata=selected.metrics_json.manual;
    const responsible=metadata&&typeof metadata==='object'&&'responsibleFunction' in metadata&&typeof metadata.responsibleFunction==='string'?metadata.responsibleFunction:standard?.owner_function||null;
    return {id:selected.id,...base,...(manual?{standardLabel:standard?.title.replace(/\b[a-z]/g,c=>c.toUpperCase())||null,...reportedProblem(selected.title,standard?.standard_key)}:{}),responsibleFunction:responsible,
      ...(canReadDetails?{href:manual?'/operations/signals?signal='+encodeURIComponent(selected.id):'/operations/signals#signal-'+encodeURIComponent(selected.id)}:{})};
  };
  // Display chronology is independent of the existing highest-severity summary.
  const detected=(value:string)=>Number.isFinite(Date.parse(value))?Date.parse(value):-Infinity;
  const items=[...active].sort((a,b)=>detected(b.detected_at)-detected(a.detected_at)||a.id.localeCompare(b.id)).map(project);
  // Keep the canonical per-record list for links and reporting. Only send
  // position references and due flags to the operational cards.
  const positions=new Map<string,number>();
  const byId=new Map(active.map(row=>[row.id,row]));
  for(const [index,item] of items.entries()){
    const row=item.id?byId.get(item.id):undefined;
    if(!row?.signal_key.startsWith(MANUAL_PREFIX))continue;
    if(row.updated_at&&(signalAge(row.updated_at)??0)>=reviewDays)item.reviewDue=true;
    const key=topicKey(row),previous=positions.get(key);
    if(previous===undefined)positions.set(key,index);
    else items[previous].group=item.group=previous;
  }
  const first=ordered[0]?project(ordered[0]):null;
  return {sourceStatus:'CURRENT',active:active.length,attention:active.filter(s=>s.severity==='ATTENTION'||s.severity==='CRITICAL').length,
    strongest:first?{title:first.title,severity:first.severity,status:first.status,...('standardLabel' in first?{standardLabel:first.standardLabel}:{})}:null,items};
}

/** Existing House/Front Desk callers retain their exact management-detail behavior. */
export function projectGuestSignals(model:ThreeSOverview,manualDetails=false){return projectSignals(model,manualDetails,true);}
/** Evidence, sources and investigation fields are absent from this operational DTO. */
export function projectOperationalGuestSignals(model:OperationalSignalModel,canReadDetails=false){return projectSignals(model,true,canReadDetails);}
