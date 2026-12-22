import type {RosterPerson,ToolFunction} from './tools';
import {isApapachoOnCall247} from '@/config/properties/apapacho-on-call';

export const volunteerProperty='8335835769864192';
export const volunteerScope='volunteer-directory-v1:'+volunteerProperty;
export const volunteerUrl='/api/operations/volunteers';
export const volunteerPage='/operations/volunteers';
export const departments:ToolFunction[]=['Activities','Bar','Front Desk','Night','Cleaning','Maintenance','Management'];
export const talents=['Hosting','Music & DJ','Photography','Social media','Languages','Sports & games'];
export type VolunteerFields={
 name:string;primaryFunction:ToolFunction;functions:ToolFunction[];active:boolean;
 arrival:string;departure:string;dob:string;nationality:string;about:string;interests:string[];other:string;comments:string;
};
export type Volunteer=VolunteerFields&{id:string;version:string;portrait:boolean;passport:boolean};
export const blankVolunteer=():Volunteer=>({id:'',version:'',portrait:false,passport:false,name:'',primaryFunction:'Activities',functions:['Activities'],active:true,arrival:'',departure:'',dob:'',nationality:'',about:'',interests:[],other:'',comments:''});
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
export function parseVolunteer(raw:unknown,today:string):VolunteerFields{
 if(!raw||typeof raw!=='object')throw new VolunteerError('Profile required.');
 const v=raw as VolunteerFields,name=field(v.name,120),arrival=date(v.arrival),departure=date(v.departure),dob=date(v.dob);
 if(name.length<2)throw new VolunteerError('Enter a name.');
 if(arrival&&departure&&arrival>departure)throw new VolunteerError('Departure cannot be before arrival.');
 if(dob&&(dob>=today||arrival&&dob>=arrival))throw new VolunteerError('Check the date of birth.');
 if(typeof v.active!=='boolean'||!departments.includes(v.primaryFunction)||!Array.isArray(v.functions)||v.functions.some(f=>!departments.includes(f)))throw new VolunteerError('Check the scheduling details.');
 if(!Array.isArray(v.interests)||v.interests.some(t=>!talents.includes(t)))throw new VolunteerError('Check the interests.');
 return {name,arrival,departure,dob,primaryFunction:v.primaryFunction,active:v.active,functions:[...new Set([v.primaryFunction,...v.functions])],nationality:field(v.nationality,90),about:field(v.about,2400),other:field(v.other,300),comments:field(v.comments,4000),interests:[...new Set(v.interests)]};
}
