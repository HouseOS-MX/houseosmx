import type {RosterPerson,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {addScheduleDays,weekStartForDate} from '@/domain/schedule-roster';

export const profilePerson:RosterPerson={id:'synthetic-person',name:'Synthetic Original',userCode:'54',authUserId:'synthetic-login',primaryFunction:'Front Desk',functions:['Front Desk'],active:true,phone:'',photo:'saved-photo-reference'};
export const profileAssignment=(id:string,date:string,who=profilePerson):ScheduleAssignment=>({id,date,personId:who.id,person:who.name,function:'Front Desk',position:'Reception',start:'11:00',end:'16:00',location:'Apapacho',status:'PUBLISHED'});
export function profileFixture():ToolsState{
 const others=['one','two','three'].map(id=>({...profilePerson,active:false,id:'synthetic-other-'+id,name:'Synthetic other '+id,authUserId:undefined,userCode:undefined,photo:undefined,primaryFunction:'Bar' as const,functions:['Bar' as const]}));
 const rows=[...Array.from({length:16},(_,i)=>profileAssignment('linked-'+i,addScheduleDays('2026-10-19',i))),...['2026-10-26','2026-10-27','2026-10-28','2026-10-31','2026-11-01'].map((date,i)=>profileAssignment('unrelated-invalid-'+i,date,others[i%others.length]))];
 return {people:[structuredClone(profilePerson),...others],scheduleAssignments:rows,scheduleStatus:'PUBLISHED',schedulePublications:Object.fromEntries([...new Set(rows.map(row=>weekStartForDate(row.date)))].map(week=>[week,{weekStart:week,status:'PUBLISHED' as const,publishedAt:'2026-10-18T18:00:00Z',publishedBy:'Synthetic Publisher'}])),calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
}
export function renamedProfile(before:ToolsState):ToolsState{
 return {...before,people:before.people.map(row=>row.id===profilePerson.id?{...row,name:'Synthetic Renamed',email:'',availability:'',notes:'',capabilities:[]}:row),scheduleAssignments:before.scheduleAssignments.map(row=>row.personId===profilePerson.id?{...row,person:'Synthetic Renamed'}:row)};
}
