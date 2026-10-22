import {sourceState} from './event-to-activity';
import type {CalendarEvent} from '@/domain/tools';
/** Exact requested identifiers, synthetic content only. Frozen tests use 22 October 2026. */
export const adoptionDates=[
 ['2026-10-23','EVT-1792524668197-y9y3'],
 ['2026-10-30','EVT-1792527808653-nvvz'],
 ['2026-10-31','EVT-1792528333510-cklp'],
 ['2026-11-01','EVT-1792528526620-0bmq'],
] as const;
export function adoptionState(){
 const state=sourceState(),source=state.calendarEvents[0],plan=state.eventPlans[0];
 Object.assign(source,{id:'special-dia-de-muertos-2026',type:'SPECIAL_DATE',date:'2026-10-31',title:'Synthetic reusable festival brief'});
 Object.assign(plan,{id:'plan-special-dia-de-muertos-2026',eventId:source.id});
 plan.departmentWork=Array.from({length:19},(_,i)=>({...structuredClone(plan.departmentWork![0]),id:'source-action-'+i,task:'Synthetic planning responsibility '+(i+1),status:i%2?'BLOCKED':'DONE',dependencyIds:i?['source-action-'+(i-1)]:[],blockedReason:'Historical blocker',scheduledAt:'2026-10-30T18:00'}));
 for(const [date,id] of adoptionDates)state.calendarEvents.push({...source,id,type:'EVENT',date,title:'Synthetic existing party '+date,start:'18:30',end:'23:59',location:'Existing terrace',owner:'Management',promise:'Existing date-specific guest promise',recurrenceSeriesId:'retained-existing-link'});
 state.calendarEvents.push({...source,id:'distinct-recurring',type:'ACTIVITY',date:'2026-10-30',title:'Distinct recurring activity',start:'19:00',end:'20:00',location:'Common room',recurrenceSeriesId:'other-series',activityStandardId:'other-standard',activityStandardVersion:2});
 state.marketingItems.push({id:'existing-marketing',eventId:adoptionDates[1][1]} as never);
 state.scheduleAssignments.push({id:'existing-shift',activityId:adoptionDates[1][1]} as never);
 return state;
}
export const adoptionInput=(target:CalendarEvent)=>({sourceId:'special-dia-de-muertos-2026',targetType:'EVENT' as const,date:target.date,title:target.title,start:target.start,end:target.end,location:target.location,owner:target.owner,targetId:target.id,createdId:'attempt-'+target.id,planningReviewed:true,reviewedConflictIds:target.date==='2026-10-30'?['distinct-recurring']:[]});
