import {pastBarTarget,pastCelebrationDate} from '@/domain/deeper-house-review';
import type {GuestMomentRecord} from '@/domain/guest-moments';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import {operatingDateFor} from '@/domain/operating-day';
import {requirementKey,type Requirement} from '@/domain/requirement';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import type {getCurrentRequirementPopulation} from './current-requirement-demand';
import {planVersion} from './guest-moment-plan-request';
import {readGuestMoments} from './guest-moment-store';

type Population=Awaited<ReturnType<typeof getCurrentRequirementPopulation>>;

function pastBar(row:Requirement,day:string){
 const p=row.policy;
 if(row.source!=='SYSTEM'||row.subjectType!=='HOUSE'||row.subjectId!==row.sourceRef||row.ownerFunction!=='Bar'||row.priority!=='NORMAL'
  ||!pastBarTarget(row.sourceRef,day)||p.source!=='PUBLISHED_STANDARD'||p.standardId!=='std-bar-revenue-pace'||p.standardVersion!==1
  ||p.signalKey!=='bar-revenue-pace'||p.verificationPolicy!=='SYSTEM · PARROT'||p.automaticAssignment!==false||p.deadlinePolicy!=='SOURCE'
  ||p.evidencePolicy?.length!==1||p.evidencePolicy[0]!=='PARROT_FINISHED_ORDER_NET_SALES_AFTER_DISCOUNTS')return false;
 // A live Parrot refresh adds a source fingerprint. Staff evidence must stay visible.
 const date=row.sourceRef.slice(-10);
 return Date.parse(row.deadline||'')===Date.parse(date+'T23:59:59-06:00')&&row.evidenceIds.length>0&&row.evidenceIds.every(id=>/^[0-9a-f]{64}$/.test(id));
}

function birthdayExecution(row:Requirement){
 const p=row.policy;
 return row.source==='GUEST'&&row.sourceRef.startsWith('guest-moment-execution:')&&row.subjectType==='RESERVATION'&&row.ownerFunction==='Front Desk'
  &&(row.priority==='NORMAL'||row.priority==='HIGH')&&p.source==='SOURCE_TRUTH'&&!p.standardId&&!p.signalKey
  &&p.verificationPolicy==='HOUSE_OS · Guest Moment final disposition'&&p.deadlinePolicy===(row.deadline?'SOURCE':'NONE')
  &&p.evidencePolicy?.length===0&&row.evidenceIds.length===0;
}

function pastExecution(row:Requirement,moment:GuestMomentRecord,day:string){
 const plan=moment.decision;
 // Earlier records can have the same ID for activation and delivery.
 if(moment.kind!=='BIRTHDAY'||moment.status!=='AUTHORIZED'||moment.completion||!moment.key
  ||moment.activationRequirementId&&moment.activationRequirementId!==row.id
  ||!moment.reservationID||moment.reservationID!==row.subjectId||!plan?.decidedAt||plan.legacySpendUnknown
  ||row.sourceRef!==`guest-moment-execution:${moment.key}:${planVersion(plan)}`)return null;
 // Only the producer's imminent birthday priority is automatic.
 if(row.priority==='HIGH'&&(moment.sourceFacts?.birthdayInDays??99)>1)return null;
 return pastCelebrationDate(moment,day);
}

/** Presentation only. The caller supplies unacknowledged rows. A dated source
 * can move to older review without closing, changing or dropping the work. */
export async function pastHandoverReminders(rows:Requirement[],population:Population,issues:string[]):Promise<Map<string,string>>{
 const result=new Map<string,string>(),guests:Requirement[]=[];
 const {context,controls}=population,day=operatingDateFor();
 if(!Array.isArray(context.tasks)||!Array.isArray(context.guestCases)||!controls||typeof controls!=='object'||Array.isArray(controls))return result;
 const protectedIds=new Set(population.current.flatMap(r=>r.relatedRequirementIds??[]));
 for(const [id,control] of Object.entries(controls)){
  protectedIds.add(id);
  if(Array.isArray(control?.dependencyIds))for(const dependency of control.dependencyIds)protectedIds.add(dependency);
 }
 for(const item of population.uncertain)protectedIds.add(item.requirement.id);
 for(const row of rows){
  if(row.source!=='SYSTEM'&&row.source!=='GUEST')continue;
  const p=row.policy;
  if(row.propertyId!==HANDOVER_PROPERTY||row.status!=='OPEN'||row.assignedPersonId||row.currentDemand||row.verification||row.satisfiedAt
   ||row.roomId||row.guestCaseId||row.eventId||row.maintenanceId||row.relatedRequirementIds?.length||protectedIds.has(row.id)
   ||p.guestOperationalHandoff||p.checklistId||p.assignmentCapability||p.automaticAssignment||p.creationIssue||p.deadlineIssue
   ||p.independentVerification!==false||p.escalationPolicy?.length!==0||!Array.isArray(row.evidenceIds)
   ||row.key!==requirementKey({...row,standardId:p.standardId}))continue;
  const bar=pastBar(row,day);
  if(!bar&&!birthdayExecution(row))continue;
  if(context.tasks.some(t=>!t||t.requirementId===row.id||t.sourceRef===row.id||t.sourceRef===row.sourceRef||t.id?.startsWith(`requirement:${row.id}:`)))continue;
  if(context.guestCases.some(g=>!g||g.operationalHandoff?.requirementId===row.id||!bar&&g.status!=='RESOLVED'&&g.reservationID===row.subjectId))continue;
  if(bar)result.set(row.id,'Bar target · '+row.sourceRef.slice(-10));
  else{
   if(row.deadline){
    try{if(operatingDateFor(new Date(requirementTimestamp(row.deadline)))>=day)continue;}
    catch{continue;}
   }
   guests.push(row);
  }
 }
 if(!guests.length)return result;
 const byId=new Map<string,GuestMomentRecord|null>();
 const warning='Some Guest Moment dates could not be confirmed. Those reminders remain current.';
 try{
  for(const moment of Object.values((await readGuestMoments()).state)){
   const id=moment.executionRequirementId||moment.requirementId;
   if(id)byId.set(id,byId.has(id)?null:moment);
  }
 }catch{issues.push(warning);return result;}
 for(const row of guests){
  const moment=byId.get(row.id);
  if(!moment){if(!issues.includes(warning))issues.push(warning);continue;}
  const date=pastExecution(row,moment,day);
  if(date)result.set(row.id,'Guest Moment · '+date);
 }
 return result;
}
