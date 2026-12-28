import type {RosterPerson} from '@/domain/tools';
import type {Level} from '@/domain/employees';
import {editorRole} from '@/domain/volunteers';

const leadership=new Set(['person-mario','person-deanna','person-jules','PERSON-1788384155981-sntr']);
const operations=new Set(['person-michael','PERSON-1788384241857-203k']);
const houseManager='PERSON-af68e29b-c1a7-4ff8-89cc-5e89654a43ae';
export type Assignment={fields:{reportsTo:string}};
export function employeeLevel(p:RosterPerson):Level{
 if(leadership.has(p.id))return 'Leadership';
 if(operations.has(p.id))return 'OPS';
 if(p.id===houseManager)return 'House Manager';
 return 'Employee';
}
export function identifyViewer(people:RosterPerson[],user:{id:string;role:string;active:boolean},houseManagerAccess:boolean){
 const linked=people.filter(p=>p.authUserId===user.id),actor=linked[0];
 if(!user.active||!user.id||user.role==='Volunteer'||linked.length!==1||!actor.active||actor.staffType==='VOLUNTEER'
  ||people.filter(p=>p.id===actor.id).length!==1)return;
 const level=employeeLevel(actor);
 if(level==='Employee')return;
 if(level==='House Manager'?(!houseManagerAccess||user.role!=='Front Desk Lead'):editorRole(actor.id)!==user.role)return;
 // Reporting assignments are separate from visibility, status and dismissal rights.
 const canSetReportsTo=level==='Leadership'||(level==='OPS'&&actor.id==='person-michael');
 return {actor,level,canSetReportsTo};
}
export function mayReadEmployee(viewer:NonNullable<ReturnType<typeof identifyViewer>>,p:RosterPerson,last?:Assignment){
 if(p.staffType==='VOLUNTEER')return false;
 const level=employeeLevel(p);
 if(viewer.level==='Leadership')return true;
 if(level==='Leadership'||level==='OPS')return false;
 if(viewer.level==='OPS')return true;
 return level==='Employee'&&p.id!==viewer.actor.id&&last?.fields.reportsTo===viewer.actor.id;
}
