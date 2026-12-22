import type {RosterPerson,ToolFunction} from './tools';
import {isApapachoOnCall247} from '@/config/properties/apapacho-on-call';

export const volunteerProperty='8335835769864192';
export const volunteerScope='volunteer-directory-v1:'+volunteerProperty;
export const volunteerUrl='/api/operations/volunteers';
export const volunteerBeds=['1','2','3','4','5','6','7','8'];
export const volunteerPage='/operations/volunteers';
export const departments:ToolFunction[]=['Activities','Bar','Front Desk','Night','Cleaning','Maintenance','Management'];
export const talents=['Hosting','Music & DJ','Photography','Social media','Languages','Sports & games'];
export const defaultOptions={
 interests:talents,
 aptitudes:['Sociable','Organized','Proactive','Reliable','Creative','Detail-oriented','Strong communicator','Independent'],
 suitability:['Front Desk','Bar','Activities & events','Guest engagement','Housekeeping','Maintenance','Marketing & content'],
};
export type ProfileOptions=typeof defaultOptions;
export const stages=['Verbal warning','Written warning','Final warning','Dismissal','General note'] as const;
export type DisciplineNote={stage:typeof stages[number];date:string;notes:string};
export type DisciplineRecord=DisciplineNote&{at:string;by:string};
export type VolunteerFields={
 name:string;primaryFunction:ToolFunction;functions:ToolFunction[];active:boolean;
 bedNumber:string;arrival:string;departure:string;dob:string;nationality:string;about:string;interests:string[];aptitudes:string[];suitability:string[];other:string;comments:string;
};
export type Volunteer=VolunteerFields&{id:string;version:string;portrait:boolean;passport:boolean;discipline:DisciplineRecord[]};
export const blankVolunteer=():Volunteer=>({id:'',version:'',portrait:false,passport:false,name:'',primaryFunction:'Activities',functions:['Activities'],active:true,bedNumber:'',arrival:'',departure:'',dob:'',nationality:'',about:'',interests:[],aptitudes:[],suitability:[],discipline:[],other:'',comments:''});
export function stayStatus(v:VolunteerFields,today:string){
 if(!v.active||v.departure&&v.departure<today)return 'Past';
 if(v.arrival&&v.arrival>today)return 'Upcoming';
 return 'Active';
}
export function editorRole(id:string){
 if(isApapachoOnCall247(id))return 'General Manager';
 if(id==='person-jules'||id==='person-mario')return 'Owner';
 if(id==='PERSON-298fc5d6-6d29-459b-b7e6-bc7e44990db2')return 'Operations Manager';
}
export function volunteerEditor(people:Pick<RosterPerson,'id'|'active'|'authUserId'|'staffType'>[],user:{id:string;active:boolean;role:string}){
 const matches=people.filter(p=>p.authUserId===user.id);
 const person=matches[0];
 return !!user.active&&!!user.id&&matches.length===1&&person.active===true&&person.staffType!=='VOLUNTEER'
  &&people.filter(p=>p.id===person.id).length===1&&editorRole(person.id)===user.role;
}
export class VolunteerError extends Error{constructor(message:string,public status=400){super(message)}}
function field(value:unknown,max:number){
 if(typeof value!=='string'||value.includes('\0')||value.length>max)throw new VolunteerError('Check the text and field lengths.');
 return value.trim();
}
function date(value:unknown){
 const s=field(value,10);
 if(s&&(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s))throw new VolunteerError('Enter a valid date.');
 return s;
}
function labels(value:unknown){
 if(!Array.isArray(value)||value.length>80)throw new VolunteerError('Choose up to 80 options per section.');
 const result=value.map(x=>field(x,60));
 if(result.some(x=>!x||/[\r\n]/.test(x))||new Set(result.map(x=>x.toLowerCase())).size!==result.length)
  throw new VolunteerError('Use distinct, non-empty options up to 60 characters.');
 return result;
}
export function parseOptions(raw:unknown):ProfileOptions{
 const o=raw as ProfileOptions;
 return {interests:labels(o?.interests),aptitudes:labels(o?.aptitudes),suitability:labels(o?.suitability)};
}
export function parseNote(raw:unknown,today:string):DisciplineNote{
 const v=raw as DisciplineNote;
 if(!v||!stages.includes(v.stage))throw new VolunteerError('Choose a disciplinary stage.');
 const day=date(v.date),notes=field(v.notes,4000);
 if(!day||day>today||!notes)throw new VolunteerError('Include notes and a date no later than today.');
 return {stage:v.stage,date:day,notes};
}
export function parseVolunteer(raw:unknown,today:string,options=defaultOptions,previous?:Partial<VolunteerFields>):VolunteerFields{
 if(!raw||typeof raw!=='object')throw new VolunteerError('Profile required.');
 const v=raw as VolunteerFields,name=field(v.name,120),arrival=date(v.arrival),departure=date(v.departure),dob=date(v.dob);
 // Older open editors omit this field. Only a deliberate empty selection clears it.
 const bedNumber=v.bedNumber===undefined?previous?.bedNumber??'':v.bedNumber;
 if(bedNumber!==''&&!volunteerBeds.includes(bedNumber))throw new VolunteerError('Choose bed 1–8 or Unassigned.');
 if(name.length<2)throw new VolunteerError('Enter a name.');
 if(arrival&&departure&&arrival>departure)throw new VolunteerError('Departure cannot be before arrival.');
 if(dob&&(dob>=today||arrival&&dob>=arrival))throw new VolunteerError('Check the date of birth.');
 if(typeof v.active!=='boolean'||!departments.includes(v.primaryFunction)||!Array.isArray(v.functions)||v.functions.some(f=>!departments.includes(f)))throw new VolunteerError('Check the scheduling details.');
 const selected=parseOptions({interests:v.interests,aptitudes:v.aptitudes??previous?.aptitudes??[],suitability:v.suitability??previous?.suitability??[]});
 for(const key of ['interests','aptitudes','suitability'] as const){
  if(selected[key].some(t=>!options[key].includes(t)&&!previous?.[key]?.includes(t)))throw new VolunteerError('Options changed. Refresh before saving.',409);
 }
 return {name,bedNumber,arrival,departure,dob,primaryFunction:v.primaryFunction,active:v.active,functions:[...new Set([v.primaryFunction,...v.functions])],nationality:field(v.nationality,90),about:field(v.about,2400),other:field(v.other,300),comments:field(v.comments,4000),...selected};
}
