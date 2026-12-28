import type {Approval} from './approval';
import type {ControlQueueItem} from '@/server/control-engine';
import type {Requirement} from './requirement';
import {operatingDateFor} from './operating-day';

// A prior day's sales target stays in the department history only.
export function pastBarTarget(ref:string,day:string){
 const target=/^bar-revenue-pace:(\d{4}-\d{2}-\d{2})$/.exec(ref)?.[1];
 if(!target||target>=day)return false;
 const parsed=new Date(target+'T00:00:00Z');
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===target;
}

// A presentation of existing work. No lifecycle, escalation or policy changes.
export function reviewRow(item:ControlQueueItem, alert:boolean, risk:boolean, at:string, name?:string) {
 const past=!!item.sourceRef?.startsWith('bar-revenue-pace:')&&pastBarTarget(item.sourceRef,operatingDateFor(new Date(at)));
 const status=item.requirementStatus||item.status;
 const failed=status==='REJECTED';
 const blocked=status==='BLOCKED'||status==='DISPUTED'||item.physicalExecutionBlocked===true;
 const verify=status==='WAITING_VERIFICATION';
 const attention=alert&&item.actionableNow!==false;
 const atRisk=alert&&risk;
 const overdue=attention&&!past&&Date.parse(item.deadline)<Date.parse(at);
 const owner=name||(/^PERSON-/i.test(item.owner)?item.ownerFunction:item.owner)||'Unassigned';
 const next=verify?'Check the evidence before signing off':failed?'Review the rejection and agree a correction':
  blocked?'Confirm what is blocking the work':owner==='Unassigned'?'Assign someone to follow through':
  overdue?'Confirm the delay and agree a new commitment':item.actionableNow===false?'Check the current dependency':'';
 return {requirementId:item.requirementId,observation:item.observation,requiredOutcome:item.requiredOutcome,
  owner,deadline:item.deadline,priority:item.priority,status,attention,atRisk,verify,overdue,past,failed,blocked,next};
}
export type ReviewRow=ReturnType<typeof reviewRow>&{profileSources?:{id:string;label:string}[]};

export function managementReview(rows:ReviewRow[]) {
 const retiredTargets=rows.filter(r=>r.past);
 const current=rows.filter(r=>!r.past);
 const issues=current.filter(r=>r.failed||r.blocked);
 const decisions=current.filter(r=>r.attention||r.atRisk||r.verify||r.failed||r.blocked);
 const rank=(r:ReviewRow)=>r.atRisk?0:r.failed||r.blocked?1:r.overdue?2:r.verify?3:4;
 decisions.sort((a,b)=>rank(a)-rank(b));
 return {decisions,issues,retiredTargets,other:current.filter(r=>!r.attention&&!r.atRisk&&!r.verify&&!r.failed&&!r.blocked)};
}

// Count distinct recorded rejections, never the number of times a routine standard ran.
export function repeatedRejections(history:Requirement[]) {
 const groups=new Map<string,{title:string;ids:Set<string>}>();
 for(const r of history) {
  const key=r.policy.standardId;
  if(!key||!(r.status==='REJECTED'||r.verification?.result==='REJECTED'))continue;
  const group=groups.get(key)??{title:r.policy.standardTitle||key,ids:new Set<string>()};
  group.ids.add(r.id);
  groups.set(key,group);
 }
 return [...groups.values()].filter(g=>g.ids.size>1).map(g=>({title:g.title,ids:[...g.ids]})).sort((a,b)=>b.ids.length-a.ids.length);
}

// A missing day means the comparison is incomplete, even if other days have no gaps.
export function inspectionWeek(days:{date:string;missing?:string[]|null}[],dates:string[]) {
 const rows=dates.map(date=>days.find(d=>d.date===date)?.missing).filter((v):v is string[]=>Array.isArray(v));
 return {covered:rows.length,total:rows.length===7?rows.reduce((n,list)=>n+list.length,0):null};
}

/** Never infer the occasion from the request timestamp. A later agreed
 * celebration has its own date and may be in a different operating week. */
export function pastCelebrationDate(data:{birthdayDate?:unknown;celebrationDate?:unknown;celebrationForKey?:unknown}|undefined,day:string){
 const date=data?.celebrationDate??(data?.celebrationForKey?null:data?.birthdayDate);
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>=day)return null;
 const parsed=new Date(date+'T00:00:00Z');
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date?date:null;
}

export function pastBirthdayRequest(row:Approval,day:string){
 return row.subjectType==='GUEST_MOMENT'?pastCelebrationDate(row.metadata,day):null;
}

/** Only an explicitly archived, unchanged past request leaves the alert queue.
 * The approval, guest plan and authority to decide remain intact. */
export function archivedBirthdayAlert(row:Approval,day:string){
 const marker=row.deeperHouseArchive;
 if(!marker||row.status!=='PENDING'||row.dueAt||row.decidedAt||row.policyKey!=='GUEST_MOMENT_SPEND_GM')return false;
 const occasion=pastBirthdayRequest(row,day);
 return !!occasion&&occasion===marker.occasion&&marker.id===row.id&&marker.requestedAt===row.requestedAt
  &&Number.isFinite(marker.amount)&&marker.amount===row.amount&&Number.isFinite(Date.parse(marker.archivedAt));
}
