import {timedOpenings} from './schedule-timed-openings';
import type {CoverageShift} from './staff-overview';
import type {ToolsState} from './tools';
import {operatingWeek,responsibilityForAssignment} from './schedule-responsibilities';
import {scheduleActiveAt,scheduleInterval,scheduleTouchesDate,scheduleWeekDates,weekStartForDate} from './schedule-roster';

export function coverageClock(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const part=(key:string)=>parts.find(p=>p.type===key)?.value||'';
 return {date:`${part('year')}-${part('month')}-${part('day')}`,minute:Number(part('hour'))*60+Number(part('minute'))};
}

/** Read-only presentation of the already-authorized canonical roster. Never ensures or saves a week. */
export function coverageSchedule(state:Partial<ToolsState>,date:string,propertySchedule=false){
 const week=weekStartForDate(date),days=scheduleWeekDates(week),snapshot=operatingWeek(state,week),clock=coverageClock();
 const published=(state.scheduleAssignments||[]).filter(r=>r.status==='PUBLISHED').sort((a,b)=>a.start.localeCompare(b.start));
 const project=(r:typeof published[number]):CoverageShift=>({id:r.id,personId:r.personId||null,person:r.person,function:r.function,position:r.position,date:r.date,start:r.start,end:r.end,...(r.activityId?{activityId:r.activityId}:{}),...(r.endDate?{endDate:r.endDate}:{}),templateSlotId:responsibilityForAssignment(snapshot,r)?.id,support:/\bapoyo\b/i.test(r.notes||''),active:scheduleActiveAt(r,date,clock.minute)});
 // Never infer openings from a partial scope, defaults or an unpublished draft.
 const includeOpenings=propertySchedule&&snapshot.published&&state.schedulePublications?.[week]?.status==='PUBLISHED'
  &&state.scheduleTemplateWeeks?.includes(snapshot)&&Array.isArray(state.scheduleAssignments);
 return {...(includeOpenings?{openings:timedOpenings(snapshot,date,published)}:{}),shifts:published.filter(r=>scheduleTouchesDate(r,date)).map(project),weekShifts:published.filter(r=>days.some(d=>scheduleTouchesDate(r,d))).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)).map(project),cleaningPositions:snapshot.slots.filter(s=>s.department==='Cleaning'&&!s.archived).sort((a,b)=>a.order-b.order).map(s=>({id:s.id,name:s.name}))};
}

/** Scheduled time is not an attendance assertion. An unconfirmed date cannot be called current. */
export function coverageShiftStatus(row:CoverageShift,date:string,now=new Date()){
 const clock=coverageClock(now);
 if(!row.date)return 'Published shift · date not established';
 if(date!==clock.date)return 'Dated schedule · current status unknown';
 const range=scheduleInterval({...row,date:row.date});
 if(!range)return 'Hours not set';
 const current=Date.parse(`${clock.date}T00:00:00Z`)/60000+clock.minute;
 return current<range.start?'Next scheduled':current>=range.end?'Ended':'Scheduled now';
}

/** Confirmed published interval only. This never establishes physical attendance. */
export function coverageScheduledNow(row:CoverageShift,date:string,currentSource:boolean,now=new Date()){
 return currentSource&&date===coverageClock(now).date&&Boolean(row.date&&scheduleTouchesDate({...row,date:row.date},date)&&scheduleActiveAt({...row,date:row.date},date,coverageClock(now).minute));
}

/** Compact display only: all concurrent shifts, the next start (including ties), and uncertain rows. */
export function compactCoverageShifts(rows:CoverageShift[],date:string,now=new Date()){
 const clock=coverageClock(now);
 if(date!==clock.date)return rows.slice();
 const current=Date.parse(`${clock.date}T00:00:00Z`)/60000+clock.minute;
 const ranges=rows.map(row=>({row,range:row.date?scheduleInterval({...row,date:row.date}):null}));
 const next=Math.min(...ranges.flatMap(({range})=>range&&range.start>current?[range.start]:[]));
 return ranges.filter(({range})=>!range||(range.start<=current&&current<range.end)||range.start===next).map(({row})=>row);
}
