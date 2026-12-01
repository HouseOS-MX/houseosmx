import {STAFF_OVERVIEW_PROPERTY,type StaffProgramming,type StaffSection,type StaffSourceState} from './staff-overview';

/** Already-authorized published Calendar projection, shared with the existing Calendar card. */
export const selectedHouseActivity=<T extends {type:string}>(rows:readonly T[])=>rows.find(row=>row?.type==='ACTIVITY');
export type CoverageActivityOwnerSource={propertyId:string;date:string;pending?:boolean;section?:StaffSection<StaffProgramming[]>};
export type CoverageActivityOwnerView={state:StaffSourceState|'LOADING';activity:StaffProgramming|null;asOf:string|null;officialLead?:string};
export function coverageActivityOwner(source:CoverageActivityOwnerSource|undefined,date:string,allowed:boolean):CoverageActivityOwnerView|null{
 if(!allowed||!source||source.section?.state==='RESTRICTED')return null;
 const section=source.section,asOf=section?.asOf??null;
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
 if(source.propertyId!==STAFF_OVERVIEW_PROPERTY||!validDate||source.date!==date||section?.date&&section.date!==date)return {state:'UNAVAILABLE' as const,activity:null,asOf};
 if(source.pending)return {state:'LOADING' as const,activity:null,asOf};
 if(!section||section.state==='UNAVAILABLE'||!Array.isArray(section.data))return {state:'UNAVAILABLE' as const,activity:null,asOf};
 if(section.data.some(row=>!row||!['ACTIVITY','EVENT'].includes(row.type)||typeof row.id!=='string'||!row.id.trim()||typeof row.title!=='string'||!row.title.trim()||typeof row.owner!=='string')||new Set(section.data.map(row=>row.id)).size!==section.data.length||asOf!==null&&(typeof asOf!=='string'||!Number.isFinite(Date.parse(asOf))))return {state:'UNAVAILABLE' as const,activity:null,asOf};
 const activity=selectedHouseActivity(section.data);
 if(activity&&(typeof activity.id!=='string'||!activity.id.trim()||typeof activity.title!=='string'||!activity.title.trim()||typeof activity.owner!=='string'||section.data.filter(row=>row.id===activity.id).length!==1))return {state:'UNAVAILABLE' as const,activity:null,asOf};
 const brief=activity?.activityBrief;
 const officialLead=section.state==='CURRENT'&&asOf!==null&&brief?.source==='PUBLISHED_DATED_BRIEF'&&brief.propertyId===source.propertyId&&brief.eventId===activity?.id&&brief.date===date&&brief.status==='PUBLISHED'&&typeof brief.owner==='string'&&brief.owner.trim()?brief.owner.trim():undefined;
 return {state:section.state==='CURRENT'&&asOf===null?'INCOMPLETE' as const:section.state,activity:activity??null,asOf,...officialLead?{officialLead}:{}};
}
