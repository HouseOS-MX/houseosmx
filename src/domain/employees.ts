import type {RosterPerson,ToolsState,TrainingProgressStatus,TrainingFile} from './tools';
import {defaultOptions,parseVolunteer,VolunteerError,volunteerProperty,type DisciplineRecord,type ProfileOptions} from './volunteers';
import {volunteerCountries} from './volunteer-countries';
import {dayInMexico} from './owner-interventions';

export const peopleUrl='/api/operations/people';
export const employeeScope='employee-directory-v1:'+volunteerProperty;
export type Level='Leadership'|'OPS'|'House Manager'|'Employee';
export type EmployeeFields={
 name:string;department:RosterPerson['primaryFunction'];position:string;reportsTo:string;
 startDate:string;dob:string;nationality:string;about:string;comments:string;
 interests:string[];aptitudes:string[];suitability:string[];other:string;
 expiries:{key:string;date:string}[];
};
export type EmployeeFile=TrainingFile&{by:string;at:string};
export type EmployeeRecord=DisciplineRecord&{entryId:string;files:EmployeeFile[]};
export type ProgramChoice={id:string;name:string;modules:{id:string;title:string}[]};
export const evidenceLimit=8;
export type Course={
 programId:string;moduleId:string;
 key:string;title:string;program:string;status:TrainingProgressStatus;date:string;due:string;by:string;
};
export type Employee=EmployeeFields&{
 id:string;active:boolean;lastSave?:string;level:Level;version:string;portrait:boolean;document:boolean;
 discipline:EmployeeRecord[];courses:Course[];
};
export type DirectoryData={
 programs:ProgramChoice[];canAssign:boolean;revision:number;
 viewerId:string;people:Employee[];managers:{id:string;name:string;level:Level}[];level:Level;
 today:string;options:ProfileOptions;canCreate:boolean;canSetReportsTo:boolean;
};

// Review only profiles the editor can see. A department or a shift is not a reporting line.
export function needsManager(person:Pick<Employee,'id'|'active'|'level'|'reportsTo'>,directory:Pick<DirectoryData,'canSetReportsTo'|'managers'>){
 if(!directory.canSetReportsTo||!person.active||person.level==='Leadership')return false;
 return !directory.managers.some(m=>m.id===person.reportsTo&&m.id!==person.id&&
   (m.level!=='House Manager'||person.level==='Employee'));
}

export function coursesFor(state:ToolsState,id:string):Course[]{
 if(!Array.isArray(state.trainingProgress)||!Array.isArray(state.trainingPrograms))throw Error('Training unavailable');
 return state.trainingProgress.filter(row=>row.personId===id).map(row=>{
  const program=state.trainingPrograms.find(p=>p.id===row.programId);
  const module=program?.modules.find(m=>m.id===row.moduleId);
  const date=row.completedAt?dayInMexico(new Date(row.completedAt)):'';
  return {programId:row.programId,moduleId:row.moduleId,key:JSON.stringify([row.id,row.programId,row.moduleId,row.completedAt]),title:module?.title||'Module unavailable',
   program:program?program.title+' · v'+(program.version||1):'Program unavailable',status:row.status,date,due:row.dueDate||'',
   by:row.status==='CERTIFIED'?row.humanAttribution?.verifiedBy?.actorName||row.verifiedBy||'':''};
 }).sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
}
export function emptyFields(p:RosterPerson):EmployeeFields{
 return {name:p.name,department:p.primaryFunction,position:'',reportsTo:'',startDate:'',dob:'',nationality:'',about:'',comments:'',
  interests:[],aptitudes:[],suitability:[],other:'',expiries:[]};
}
export function employeeFields(data:unknown,today:string,options:ProfileOptions=defaultOptions,previous:EmployeeFields,courses:Course[]):EmployeeFields{
 const v=data as EmployeeFields;
 if(!v||typeof v.position!=='string'||v.position.length>100||/[\0\n\r]/.test(v.position)||typeof v.reportsTo!=='string'||!Array.isArray(v.expiries))
  throw new VolunteerError('Check the position, manager and certificate fields.');
 const parsed=parseVolunteer({...v,primaryFunction:v.department,functions:[v.department],active:true,bedNumber:'',arrival:v.startDate,departure:''},today,options,previous);
 if(parsed.nationality&&parsed.nationality!==previous.nationality&&!volunteerCountries.includes(parsed.nationality))
  throw new VolunteerError('Select a nationality from the list.');
 const valid=new Map(courses.filter(c=>c.status==='CERTIFIED').map(c=>[c.key,c.date]));
 const seen=new Set<string>();
 const expiries=v.expiries.map(item=>{
  const day=item?.date,key=item?.key;
  if(!valid.has(key)||seen.has(key)||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)
   ||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||day<(valid.get(key)||''))
   throw new VolunteerError('Check the certification and expiry date.');
  seen.add(key);return {key,date:day};
 });
 const {name,primaryFunction:department,arrival:startDate,dob,nationality,about,comments,interests,aptitudes,suitability,other}=parsed;
 return {name,department,startDate,dob,nationality,about,comments,interests,aptitudes,suitability,other,
  position:v.position.trim(),reportsTo:v.reportsTo,expiries};
}
