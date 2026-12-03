import {isHousekeepingAlertPaused, type HousekeepingAlertSource} from './housekeeping-alerts';
import {workTitle,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";

export type DailyBriefException={
 id:string;
 kind:"SIGNAL"|"CONTROL";
 title:string;
 summary:string|null;
 owner:string|null;
 deadline:string|null;
};

type SignalLike=HousekeepingAlertSource&{id:string;title:string;summary:string;severity:string;polarity:string};
type ControlLike=HousekeepingAlertSource&{id:string;source:string;observation:string;requiredOutcome:string;owner:string;deadline:string|null;priority:string;status:string;escalation:{level:string}};

const realDeadline=(value:string|null|undefined)=>value&&value.trim()&&value.trim().toLowerCase()!=="not configured"?value:null;

/** guestCandidates serializes the canonical category before the first ` · `.
 * Select Brief attention only; never mutate the underlying operational records.
 * Also applies to retained publications, including reads without fresh sources.
 */
export function selectDailyBriefExceptions<T extends {title:string}>(rows:T[]):T[]{
 return rows.filter(row=>row.title.split(" · ",1)[0].trim().toLowerCase()!=="room move turnover");
}

export function cloudbedsReconciliationTitle(item:CloudbedsWorkItem){
 const location=item.mappingConfidence==="UNMAPPED"?item.roomName||item.roomID||item.reservationID:workTitle(item);
 if(item.mappingConfidence==="UNMAPPED")return `Unmapped Cloudbeds unit · ${location}`;
 if(item.readinessReason==="OCCUPANCY_CONFLICT")return `Conflicting current occupancy · ${location}`;
 if(item.readinessReason==='DEPARTURE'&&item.departureCheckout?.state==='NOT_DUE')return `Checkout planned · ${location}`;
 return `Current occupant state unresolved · ${location}`;
}

/** One truthful active exception projection. Normal work and resolved history stay out. */
export function projectDailyBriefExceptions(input:{signals:SignalLike[];controls:ControlLike[];cloudbedsWork:CloudbedsWorkItem[]}):DailyBriefException[]{
 const rows:DailyBriefException[]=[];
 for(const signal of input.signals){
  if(isHousekeepingAlertPaused(signal)||signal.polarity==="STRENGTH"||!['ATTENTION','CRITICAL'].includes(signal.severity))continue;
  rows.push({id:`signal:${signal.id}`,kind:"SIGNAL",title:signal.title,summary:signal.summary||null,owner:null,deadline:null});
 }
 for(const item of input.controls){
  if(isHousekeepingAlertPaused(item)||item.source==="HOUSEKEEPING"||["VERIFIED","RESOLVED","REJECTED"].includes(item.status))continue;
  if(item.priority!=="CRITICAL"&&item.priority!=="HIGH"&&item.escalation.level==="NONE")continue;
  rows.push({id:`control:${item.id}`,kind:"CONTROL",title:item.observation,summary:item.requiredOutcome||null,owner:item.owner||null,deadline:realDeadline(item.deadline)});
 }
 for(const item of input.cloudbedsWork){
  if(item.kind!=="RECONCILE")continue;
  rows.push({id:`cloudbeds:${item.id}`,kind:"CONTROL",title:cloudbedsReconciliationTitle(item),summary:item.outcome||null,owner:item.ownerFunction||null,deadline:realDeadline(item.arrivalDeadline||item.dueAt)});
 }
 const seen=new Set<string>();
 return selectDailyBriefExceptions(rows.filter(row=>{const key=`${row.kind}:${row.id}`;if(seen.has(key))return false;seen.add(key);return true;}));
}
