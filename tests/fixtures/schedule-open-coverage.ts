import type {ToolsState} from '@/domain/tools';
import {ensureOperatingWeek} from '@/domain/schedule-responsibilities';
import {scheduleWeekDates,validateScheduleWeek} from '@/domain/schedule-roster';
import {scheduleCoverageForWeek,templateSlotAssignment} from '@/domain/schedule-templates';
import {requiredOpenCoverage} from '@/domain/schedule-open-coverage';
import type {ScheduleResponsibilityDefinition} from '@/domain/schedule-responsibility-definitions';
export const openWeek='2026-11-30',openSunday='2026-12-06';
/** Synthetic 97-shift week. No live Person, source row or staff credential. */
export function openCoverageFixture():ToolsState{
 const definitions:ScheduleResponsibilityDefinition[]=Array.from({length:10},(_,i)=>({id:`RSP-BAR-SYN-${i}@1`,responsibilityId:`RSP-BAR-SYN-${i}`,propertyId:'8335835769864192',revision:1,effectiveFrom:'2026-11-23',oneDay:false,active:true,slot:{id:`RSP-BAR-SYN-${i}`,department:'Bar',name:`Synthetic Bar coverage ${i}`,start:'19:00',end:'00:00',weekdays:[0,1,2,3,4,5,6],headcount:1,eligibleFunctions:['Bar'],required:false,severity:'INFORM',order:10+i,archived:false}}));
 const state:ToolsState=ensureOperatingWeek({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},scheduleResponsibilityDefinitions:definitions,people:[],calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]},openWeek);
 const snapshot=state.scheduleTemplateWeeks![0];
 for(const date of scheduleWeekDates(openWeek))for(const slot of snapshot.slots.filter(slot=>slot.department==='Front Desk')){
  if(date===openSunday&&slot.id==='FD-VOLUNTEER-PM')continue;
  const id=`synthetic-${date}-${slot.id}`;state.people.push({id,name:id,active:true,phone:'',primaryFunction:'Front Desk',functions:['Front Desk']});
  state.scheduleAssignments.push({...templateSlotAssignment(state,snapshot.id,slot.id,date,0,id),id:`shift-${id}`});
 }
 for(let i=0;i<70;i++){
  const id=`synthetic-bar-${i}`,date=scheduleWeekDates(openWeek)[i%7];
  state.people.push({id,name:id,active:true,phone:'',primaryFunction:'Bar',functions:['Bar']});
  state.scheduleAssignments.push({...templateSlotAssignment(state,snapshot.id,`RSP-BAR-SYN-${Math.floor(i/7)}`,date,0,id),id:`shift-${id}`});
 }
 return state;
}
export function fixtureAcknowledgement(state:ToolsState){return {version:1 as const,issues:requiredOpenCoverage(validateScheduleWeek(state.scheduleAssignments,state.people,openWeek,scheduleCoverageForWeek(state,openWeek)).issues)};}
