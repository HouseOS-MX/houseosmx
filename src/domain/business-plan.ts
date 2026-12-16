import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

export const BUSINESS_PLAN_PROPERTY='8335835769864192';
export type PlanTask={id:string;task:string;start:string;due:string;owner:string|null;verifier:string|null;status:string};
type SourceRecord={version:string;modifiedAt:string};
export type PlanSource=SourceRecord&{itemId:string;url:string;eTag?:string};
type PlanSources=Record<'bp'|'strategy'|'weekly',PlanSource>&Record<'planner'|'scorecards'|'threeWeekly',SourceRecord>;
export type PlanPeriod={number:number;start:string;end:string;title:string;acceptance:string;taskIds:string[]};
export type PlanReviewGuidance={evidence:string;nextStep:string};
export type PlanOutcome={id:string;label:string;period:string;result:string;responsibility:string;nextAction:string;signal?:{kind:'MEASURED'|'RECORDED'|'MILESTONE';value:string;label:string};proof:{text:string;source:string;url?:string;asOf:string}[]};
export type PlanOutcomeReview={reviewedAt:string;items:PlanOutcome[]};
export type PlannerProgressReview={observedAt:string;coverage:{expected:number;observed:number;complete:boolean};counts:{completed:number;overdue:number;undated:number;otherOpen:number};completedItems:{title:string;finish:string|null}[];overdueItems:{title:string;finish:string}[];currentTasks:{title:string;percentComplete:number;finish:string|null}[]};
export type PlanScheduleAssessment={state:'ON_TRACK'|'AT_RISK'|'BEHIND';periodStart:string;periodEnd:string;asOf:string;reason:string;proof:PlanOutcome['proof']};
export type PlanPeriodReview={outcome:string;managementAction:string;schedule?:PlanScheduleAssessment;comparison:{label:string;title:string;note:string}[];impact:{label:string;text:string;target?:string;remainingEvidence?:string}[]};
export type BusinessPlanSnapshot={schemaVersion:1;snapshotId:string;propertyId:string;importedAt:string;sources:PlanSources;tasks:PlanTask[];periods:PlanPeriod[];reconciliation:string;targetDecision:string;governance:string;review?:{periods:Record<string,PlanPeriodReview>;tasks:Record<string,PlanReviewGuidance>;outcomes?:PlanOutcomeReview;plannerProgress?:PlannerProgressReview}};

/** Confidential plan access is narrower than general Overview access. No new grants. */
export function canReadBusinessPlan(user:{role:string;active:boolean}|null,profile:AccessProfile|null){
 return Boolean(user?.active&&user.role==='Owner'&&profile&&hasPropertyAccess(profile,BUSINESS_PLAN_PROPERTY)&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW'));
}
const validPlanDate=(date:string|null):date is string=>Boolean(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date);
/** A dated Planner reading, not a live connection or a business-outcome score. */
export function reviewedPlannerProgress(snapshot:BusinessPlanSnapshot){
 const progress=snapshot.review?.plannerProgress;if(!progress)return null;
 const {coverage,counts}=progress;
 if(!coverage?.complete||!Number.isSafeInteger(coverage.expected)||coverage.expected<=0||coverage.observed!==coverage.expected||!counts||Object.values(counts).some(value=>!Number.isSafeInteger(value)||value<0)||Object.values(counts).reduce((sum,value)=>sum+value,0)!==coverage.observed||!Number.isFinite(Date.parse(progress.observedAt)))return null;
 if(!Array.isArray(progress.completedItems)||progress.completedItems.length!==counts.completed||!Array.isArray(progress.overdueItems)||progress.overdueItems.length!==counts.overdue||progress.overdueItems.some(item=>!item.title||!validPlanDate(item.finish))||progress.completedItems.some(item=>!item.title||item.finish!==null&&!validPlanDate(item.finish))||!Array.isArray(progress.currentTasks)||progress.currentTasks.some(item=>!item.title||!Number.isFinite(item.percentComplete)||item.percentComplete<0||item.percentComplete>100||item.finish!==null&&!validPlanDate(item.finish)))return null;
 return progress;
}
/** Use the existing confirmed House operating date and source task windows, not a newly invented week. */
export function businessPlanTasksForDate(snapshot:BusinessPlanSnapshot,date:string|null){
 if(!validPlanDate(date))return [];
 return snapshot.tasks.filter(task=>task.start<=date&&date<=task.due);
}
/** Pure presentation selection. Confidential review copy arrives only in the authorized saved response. */
export function businessPlanReview(snapshot:BusinessPlanSnapshot,date:string|null){
 const tasks=businessPlanTasksForDate(snapshot,date);
 const period=tasks.length?snapshot.periods.find(row=>Boolean(date&&row.start<=date&&date<=row.end)):undefined;
 const guidance=period?snapshot.review?.periods[period.number]:undefined;
 const missingOwners=tasks.filter(task=>!task.owner?.trim()).length;
 const accountability=!tasks.length?'Accountability not established from this import':missingOwners===tasks.length?'Owners not recorded in workbook import':missingOwners?`${missingOwners} of ${tasks.length} owners not recorded in workbook import`:'Owners recorded in workbook import';
 // An assessed execution state must be explicitly reviewed for this exact period.
 // Calendar position, imported task status and financial results never establish it.
 const assessment=guidance?.schedule,day=(at:string)=>Number.isFinite(Date.parse(at))?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at)):null;
 const assessed=Boolean(period&&date&&assessment&&['ON_TRACK','AT_RISK','BEHIND'].includes(assessment.state)&&assessment.periodStart===period.start&&assessment.periodEnd===period.end&&day(assessment.asOf)&&day(assessment.asOf)!<=date&&day(assessment.asOf)!>=period.start&&assessment.reason?.trim()&&Array.isArray(assessment.proof)&&assessment.proof.length&&assessment.proof.every(p=>p.text?.trim()&&p.source?.trim()&&p.url?.trim()&&day(p.asOf)&&Date.parse(p.asOf)<=Date.parse(assessment.asOf))&&assessment.proof.some(p=>day(p.asOf)!>=period.start));
 const remaining=period&&date?(Date.parse(period.end+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000:null;
 const schedule={state:assessed?assessment!.state:'AWAITING_CONFIRMATION',asOf:assessed?assessment!.asOf:snapshot.review?.outcomes?.reviewedAt??snapshot.importedAt,reason:assessed?assessment!.reason:'Current-period acceptance evidence is not confirmed in this reviewed import. Review the source commitments against their proof gate; missing proof does not establish delay.',proof:assessed?assessment!.proof:[],daysRemaining:Number.isFinite(remaining)?remaining:null};
 return{period,tasks,guidance,accountability,outcomes:snapshot.review?.outcomes,plannerProgress:reviewedPlannerProgress(snapshot),schedule,confirmedDate:validPlanDate(date)?date:null,
  outcome:guidance?.outcome??period?.title??'Current roadmap outcome unavailable',
  managementAction:guidance?.managementAction??'Management and functional owners: review this period’s source commitments against its proof gate.',
  commitments:tasks.map(task=>({...task,review:snapshot.review?.tasks[task.id]??{evidence:period?.acceptance??'Proof gate unavailable in this import.',nextStep:'Review this commitment with management against the recorded proof gate; confirm its owner, verifier and supporting evidence.'}})),
 };
}
export function isBusinessPlanSnapshot(value:unknown):value is BusinessPlanSnapshot{
 if(!value||typeof value!=='object')return false;
 const item=value as BusinessPlanSnapshot;
 return item.schemaVersion===1&&item.propertyId===BUSINESS_PLAN_PROPERTY&&typeof item.snapshotId==='string'&&typeof item.importedAt==='string'&&Boolean(item.sources?.planner?.version&&item.sources.planner.modifiedAt&&item.sources.scorecards?.modifiedAt&&item.sources.threeWeekly?.modifiedAt&&item.sources.weekly?.url&&item.sources.strategy?.url&&item.sources.bp?.url)&&Array.isArray(item.periods)&&typeof item.reconciliation==='string'&&typeof item.targetDecision==='string'&&typeof item.governance==='string'&&Array.isArray(item.tasks)&&item.tasks.every(task=>typeof task.id==='string'&&typeof task.task==='string'&&typeof task.start==='string'&&typeof task.due==='string'&&typeof task.status==='string');
}
