import {actionForTeam,actionTeam,briefTeams} from './event-board';
import {buildEventDaySheet} from './event-day-sheet';
import {eventDepartments} from './event-execution-plan';
import type {CalendarEvent,EventPlan} from './tools';

const teams=new Set<string>([...Object.keys(briefTeams),...eventDepartments]);
const fallback='Event team';

export function partnerTeamChoices(plan:EventPlan){
 const work=(plan.departmentWork??[]).filter(action=>action.executionRequired!==false);
 return [...teams,fallback].flatMap(team=>{
  const matches=work.filter(action=>team===fallback?!teams.has(actionTeam(action)):actionForTeam(action,team));
  return matches.length?[{team,ids:[...new Set(matches.map(action=>action.id))]}]:[];
 });
}

// The ID is only a selection key for the review screen. Exporters should
// print the time, team and reviewed task text, never the source action.
export function partnerTimeline(event:CalendarEvent,plan:EventPlan){
 const {title,date,location}=event;
 const sheet=buildEventDaySheet(event,plan.eventId===event.id?plan:{});
 const rows=[...sheet.rows,...sheet.unscheduled].map(({action,scheduledAt})=>{
  const team=actionTeam(action);
  return {id:action.id,team:teams.has(team)?team:fallback,at:scheduledAt,task:action.task};
 });
 return {title,date,location,rows};
}
