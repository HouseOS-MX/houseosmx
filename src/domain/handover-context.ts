import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {Requirement} from './requirement';
export const HANDOVER_PROPERTY='8335835769864192';
export type HandoverContext='house'|'front-desk'|'personal';
export type HandoverSummary={context:HandoverContext;current:number|null;pending:number|null;incoming:number|null;outgoing:number|null;owned:number|null;readiness:'COMPLETE'|'INCOMPLETE';coverage:string;personBound:boolean};
export function isHandoverSummary(value:unknown):value is HandoverSummary{
 if(!value||typeof value!=='object')return false;const row=value as Record<string,unknown>;
 return ['house','front-desk','personal'].includes(String(row.context))&&['COMPLETE','INCOMPLETE'].includes(String(row.readiness))&&typeof row.coverage==='string'&&typeof row.personBound==='boolean'&&['current','pending','incoming','outgoing','owned'].every(key=>row[key]===null||Number.isSafeInteger(row[key])&&Number(row[key])>=0);
}
export function existingHandoverAccess(profile:AccessProfile|null){return Boolean(profile&&hasPropertyAccess(profile,HANDOVER_PROPERTY)&&hasPermission(profile,'OPERATIONS_VIEW')&&hasPermission(profile,'HANDOVER_VIEW'));}
/** Read authority only. A canonical Person binding is additionally required on the server. */
export function personalHandoverAccess(profile:AccessProfile|null){return Boolean(profile&&hasPropertyAccess(profile,HANDOVER_PROPERTY)&&(profile.frontDeskOnly?profile.deskPersonalHandover:hasPermission(profile,'STAFF_OVERVIEW_VIEW'))&&hasPermission(profile,'SHIFT_EXECUTION'));}
export function contextualHandoverAccess(profile:AccessProfile|null,context:HandoverContext){return context==='personal'?personalHandoverAccess(profile):existingHandoverAccess(profile);}
/** Keep a fallback for custom accounts with full queue access but no contextual landing page. */
export function standaloneHandoverNeeded(profile:AccessProfile|null){return existingHandoverAccess(profile)&&!(['HOUSE_OVERVIEW_VIEW','FRONT_DESK_VIEW'] as const).some(p=>profile&&hasPermission(profile,p));}
export const handoverReturn={house:{href:'/operations/overview',label:'House overview',permission:'HOUSE_OVERVIEW_VIEW'},'front-desk':{href:'/app',label:'Front Desk',permission:'FRONT_DESK_VIEW'},personal:{href:'/operations/staff-overview/handover',label:'Your handover',permission:'STAFF_OVERVIEW_VIEW'}} as const;
export function handoverHref(context:HandoverContext){return context==='personal'?'/operations/staff-overview/handover':`/operations/handover?context=${context}&from=${context}`;}
export function parseHandoverContext(value:string|null):HandoverContext|null{return value===null?'house':['house','front-desk','personal'].includes(value)?value as HandoverContext:null;}
export type ContextRow={requirement:Requirement;transfer:{pending:boolean;nextPersonId:string}|null};
type Person={id:string;primaryFunction?:string|null};
// Exact aliases from the existing Tools function, UiRole and HouseRole vocabularies; never name matching.
const frontDeskFunction=(value:string|undefined|null)=>Boolean(value&&new Set(['front desk','front desk lead','reception','reception manager','night','night staff','night guard']).has(value.trim().replaceAll('_',' ').toLowerCase()));
export function scopedHandoverRows<T extends ContextRow>(rows:T[],context:HandoverContext,personId:string|null,people:Person[]):T[]{
 rows=rows.filter(row=>row.requirement.propertyId===HANDOVER_PROPERTY);
 if(context==='house')return rows;
 if(context==='personal')return personId?rows.filter(row=>row.requirement.assignedPersonId===personId||row.transfer?.pending&&row.transfer.nextPersonId===personId):[];
 const departmentPeople=new Set(people.filter(p=>frontDeskFunction(p.primaryFunction)).map(p=>p.id));
 return rows.filter(row=>frontDeskFunction(row.requirement.ownerFunction)||Boolean(row.requirement.assignedPersonId&&departmentPeople.has(row.requirement.assignedPersonId))||Boolean(row.transfer?.pending&&departmentPeople.has(row.transfer.nextPersonId)));
}
export type PersonalHandoverItem={id:string;priority:Requirement['priority'];status:Requirement['status'];relation:'INCOMING'|'OUTGOING'|'OWNED';createdAt:string;deadline:string|null;requestedAt:string|null;receivedAt:string|null;acceptedAt:string|null;canAcceptTransfer:boolean;canonicalHref:string|null;operationalWorkHref?:string};
/** An allowlist, never a spread: private task text, source subjects, people and evidence stay server-side. */
export function personalHandoverItems(rows:Array<ContextRow&{clocks:{currentDeadline:string|null;currentOwnerReceivedAt:string;currentOwnerAcceptedAt:string|null};transfer:{pending:boolean;nextPersonId:string;transferredAt?:string}|null}>,personId:string,canAccept:boolean,canOpenRequirement:boolean):PersonalHandoverItem[]{
 return scopedHandoverRows(rows,'personal',personId,[]).map(row=>({id:row.requirement.id,priority:row.requirement.priority,status:row.requirement.status,
  relation:row.transfer?.pending&&row.transfer.nextPersonId===personId?'INCOMING':row.transfer?.pending?'OUTGOING':'OWNED',
  createdAt:row.requirement.createdAt,deadline:row.clocks.currentDeadline,requestedAt:row.transfer?.transferredAt||null,receivedAt:row.clocks.currentOwnerReceivedAt,acceptedAt:row.clocks.currentOwnerAcceptedAt,
  canAcceptTransfer:Boolean(canAccept&&row.transfer?.pending&&row.transfer.nextPersonId===personId),canonicalHref:canOpenRequirement?`/operations/requirements/${encodeURIComponent(row.requirement.id)}`:null,
  ...(row.requirement.policy.guestOperationalHandoff?{operationalWorkHref:`/operations/staff-overview/handoff/${encodeURIComponent(row.requirement.id)}`}:{})}));
}
export function summarizeHandover(rows:ContextRow[],context:HandoverContext,personId:string|null,readiness:'COMPLETE'|'INCOMPLETE',coverage:string):HandoverSummary{
 if(context==='personal'&&!personId)return{context,current:null,pending:null,incoming:null,outgoing:null,owned:null,readiness:'INCOMPLETE',coverage:'Personal coverage is unavailable until this account is explicitly linked to a Person.',personBound:false};
 return{context,current:rows.length,pending:rows.filter(r=>r.transfer?.pending).length,incoming:personId?rows.filter(r=>r.transfer?.pending&&r.transfer.nextPersonId===personId).length:null,outgoing:personId?rows.filter(r=>r.transfer?.pending&&r.requirement.assignedPersonId===personId).length:null,owned:personId?rows.filter(r=>r.requirement.assignedPersonId===personId).length:null,readiness,coverage,personBound:Boolean(personId)};
}
