import {chargeTask,partyTerminals,testTask} from './party-terminals';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from './tools';
import {eventLocalBounds} from './event-day-sheet';

export const partyTitle='Emergency Mexican Party';
export const partyPromise='A hosted Mexican music night for in-house guests. The host will confirm the program at Front Desk.';
const baseSteps=[
 ['Activities','Confirm the lead, host, staff, space and backup contacts. Check any cancelled bookings or refunds.'],
 ['Front Desk','Correct guest notices and booking messages. Explain the change and any refunds individually.'],
 ['Activities','Confirm mariachi and DJ availability, fees and permission. If unavailable, test the approved playlist and name its operator.'],
 ['Bar','Verify staff, stock, water, payment backup and last call.'],
 ['Cleaning','Stage supplies, confirm bathroom checks and agree the handover at close.'],
 ['Security','Confirm trained door and floor cover, capacity, exits, radios and a stop-entry lead. Check the in/out count before entry.'],
 ['Activities','Brief the team, confirm sound levels and a no-jumping instruction on the terrace. Stop if cover or capacity is uncertain.'],
 ['Activities','Welcome guests after Go. Introduce confirmed performers or start the backup playlist.'],
 ['Security','Maintain the count, keep exits clear and pause entry whenever the count or coverage is uncertain.'],
 ['Activities','Close service, supervise the reset and record attendance, incidents and results.'],
 ['Front Desk','Collect guest feedback and send it to the Event Lead.']
] as const;
export const partySteps=[['Bar',chargeTask],...baseSteps.slice(0,4),['Bar',testTask],...baseSteps.slice(4)] as const;

/** No performer, expenditure, staffing, readiness or admission approval is inferred. */
export function partyBrief(event:CalendarEvent):EventPlan{
 const bounds=eventLocalBounds(event)!;
 // Date math uses local wall-clock minutes, not an instant in the browser's zone.
 const offset=(stamp:string,minutes:number)=>new Date(Date.parse(stamp+':00Z')+minutes*60_000).toISOString().slice(0,16);
 const dayAfter=offset(event.date+'T13:00',1440);
 const times=[-90,-80,-70,-60,-45,-30,-15,0,0].map(n=>offset(bounds.start,n));
 times.push(bounds.end,dayAfter>bounds.end?dayAfter:offset(bounds.end,60));
 const departmentWork=baseSteps.map(([department,task],index):EventDepartmentWork=>({
  id:'work-'+event.id+'-'+index,department,owner:department==='Activities'?'Event Lead':department,
  task,scheduledAt:times[index],status:'OPEN',phase:index<7?'BEFORE':index<10?'DURING':'AFTER',
  ...(index<7?{stage:index<3?'prep':'flight'}:{}),
  ...(department==='Security'?{supportingDepartments:['Activities']}:{})
 }));
 const plan=partyTerminals(event,{id:'plan-'+event.id,eventId:event.id,status:'PUBLISHED',intention:'Host a safe in-house alternative when an activity falls through.',
  guestPromise:partyPromise,guestAccess:'HOUSE',securityPlan:baseSteps[5][1]+' '+baseSteps[8][1],
  dependencies:['Approved venue and capacity','Trained staff and working radios','Music permissions'],
  contingencies:['No performer confirmed? Use the approved playlist.','No safe cover? Hold entry and escalate to management.'],
  decisionRules:['In-house guests only. Never promise an unconfirmed performer.','No crowd jumping on the terrace.'],
  contentCapture:['Ask permission before photographing guests.'],closeConditions:['Reset the space and log outcomes.'],
  notes:'Check the new timing with every department. Confirm any supplier or spending approval separately.',departmentWork},undefined,true);
 return {...plan,departmentWork:plan.departmentWork!.sort((a,b)=>a.scheduledAt!.localeCompare(b.scheduledAt!))};
}
