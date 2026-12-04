import type {RosterPerson} from './tools';

export const STAFF_PHOTO_MAX_BYTES=2*1024*1024;
export const STAFF_PHOTO_MAX_PIXELS=16*1024*1024;
export const standingResponsibilities=[
 {key:'overall',title:'Overall operational oversight',legacyLabel:'Deanna'},
 {key:'front-desk',title:'Front Desk responsibility',legacyLabel:'Michael'},
 {key:'bar',title:'Bar responsibility',legacyLabel:'Jorge'},
 {key:'operations',title:'Operations',legacyLabel:'Not assigned'},
 {key:'house',title:'Responsible for house',legacyLabel:'Not assigned'},
 {key:'night',title:'Night guard',legacyLabel:'Not assigned'},
] as const;
export type StandingResponsibilityKey=typeof standingResponsibilities[number]['key'];
export type StaffIdentitySurface='PEOPLE'|'COVERAGE'|'SCHEDULE';
/** Initial live pilot: upload once; retain every pending cleanup intent. */
export const STAFF_PHOTO_UPLOAD_ONLY=true;
export type StaffPhotoAudit={action:'UPLOAD'|'REPLACE'|'REMOVE';actorUserId:string;at:string;revision:number;submission?:{id:string;version:string;proof:string}};
export type StandingResponsibilityAudit={personId:string|null;displayLabel:string;actorUserId:string;at:string;revision:number};
export type StandingResponsibilityLink=StandingResponsibilityAudit&{propertyId:string;key:StandingResponsibilityKey;history?:StandingResponsibilityAudit[]};
/** Durable intent in the existing Tools document. No storage object is untracked. */
export type StaffPhotoJob={id:string;propertyId:string;personId:string;phase:'UPLOAD'|'CLEANUP';createdAt:string;actorUserId:string};
export const validStaffIdentifier=(id:unknown):id is string=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id);
export const photoVersion=(ref:unknown)=>typeof ref==='string'&&/^staff-photo:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(ref)?ref.slice(12):null;
export const photoReference=(version:string)=>`staff-photo:${version}`;
export function canonicalStaffPerson(people:readonly RosterPerson[],id:string){const matches=people.filter(p=>p.id===id);return validStaffIdentifier(id)&&matches.length===1&&matches[0].active?matches[0]:null;}
export function staffInitials(name:string){return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase();}
export function standingLink(links:readonly StandingResponsibilityLink[]|undefined,propertyId:string,key:StandingResponsibilityKey){const matches=(links||[]).filter(row=>row.propertyId===propertyId&&row.key===key);return matches.length===1?matches[0]:null;}
