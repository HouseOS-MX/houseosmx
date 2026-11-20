import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

export const BUSINESS_PLAN_PROPERTY='8335835769864192';
export type PlanTask={id:string;task:string;start:string;due:string;owner:string|null;verifier:string|null;status:string};
export type PlanSource={itemId:string;version:string;url:string;modifiedAt:string;eTag?:string};
export type PlanPeriod={number:number;start:string;end:string;title:string;acceptance:string;taskIds:string[]};
export type BusinessPlanSnapshot={schemaVersion:1;snapshotId:string;propertyId:string;importedAt:string;sources:Record<string,PlanSource>;tasks:PlanTask[];periods:PlanPeriod[];reconciliation:string;targetDecision:string;governance:string};

/** Confidential plan access is narrower than general Overview access. No new grants. */
export function canReadBusinessPlan(user:{role:string;active:boolean}|null,profile:AccessProfile|null){
 return Boolean(user?.active&&user.role==='Owner'&&profile&&hasPropertyAccess(profile,BUSINESS_PLAN_PROPERTY)&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW'));
}
/** Use the existing confirmed House operating date and source task windows, not a newly invented week. */
export function businessPlanTasksForDate(snapshot:BusinessPlanSnapshot,date:string|null){
 if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)return [];
 return snapshot.tasks.filter(task=>task.start<=date&&date<=task.due);
}
export function isBusinessPlanSnapshot(value:unknown):value is BusinessPlanSnapshot{
 if(!value||typeof value!=='object')return false;
 const item=value as BusinessPlanSnapshot;
 return item.schemaVersion===1&&item.propertyId===BUSINESS_PLAN_PROPERTY&&typeof item.snapshotId==='string'&&typeof item.importedAt==='string'&&Boolean(item.sources?.planner?.url)&&Array.isArray(item.periods)&&typeof item.reconciliation==='string'&&typeof item.targetDecision==='string'&&typeof item.governance==='string'&&Array.isArray(item.tasks)&&item.tasks.every(task=>typeof task.id==='string'&&typeof task.task==='string'&&typeof task.start==='string'&&typeof task.due==='string'&&typeof task.status==='string');
}
