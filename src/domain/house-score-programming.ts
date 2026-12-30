import {occurrenceWork} from '@/domain/weekly-action-dates';
import {eventStage} from './event-board';
import {eventStartAt} from './event-readiness-three-s';
import {programmingCheckKeys} from './frontdesk-programming';
import {completionTime} from './preflight-timing';
import type {CalendarEvent,EventPlan} from './tools';
import type {HouseScoreInput} from './house-day-score';

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const at=(day:string,time:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time)?eventStartAt({date:day,start:time})?.getTime():undefined;
const titles=['details','brief','owner','readiness','guest impact'];
export type ProgramEvidence={
  calendarEvents:CalendarEvent[];eventPlans:EventPlan[];
  checks:Record<string,unknown>;updatedAt?:string;readiness:Record<string,string>;
};

// The Daily Brief reminder is unchanged. For points the event start is the
// strict cutoff, irrespective of how often the dashboard was refreshed.
export function scoreProgramming(date:string,now:Date,data:ProgramEvidence|null){
  const items:HouseScoreInput[]=[];
  const base=(key:string,label:string,credit:HouseScoreInput['credit'],detail:string,preflightCount?:number,units?:HouseScoreInput['units'])=>
    items.push({key,label,credit,detail,area:'Activities',...(preflightCount?{preflightCount}:{}),...(units?{units}:{})});
  const unknown=()=>{
    base('preflight','Event and activity preflights','UNCONFIRMED','Program or checks unavailable');
    base('execution','Event execution','UNCONFIRMED','Execution records unavailable');
    return items;
  };
  if(!data||!Array.isArray(data.calendarEvents))return unknown();
  const events=data.calendarEvents.filter(e=>e.date===date&&e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type));
  if(new Set(events.map(e=>e.id)).size!==events.length||events.some(e=>!e.id||!e.title))return unknown();
  const time=now.getTime(),gaps:string[]=[],work:string[]=[],upcoming:string[]=[];
  let due=0,passed=0,unknownDue=0,missingPlan=false,pendingWork=false,total=0,done=0;
  for(const e of events){
    const start=at(date,e.start);
    if(!start){unknownDue++;gaps.push(e.title+' · start time missing');continue;}
    const title=e.title.trim().slice(0,90);
    const missing=programmingCheckKeys.flatMap((k,i)=>data.checks[e.id+':'+k]===true?[]:[titles[i]]);
    const readiness=data.readiness[e.id];
    const held=readiness&&readiness!=='UNKNOWN'&&readiness!=='READY';
    if(held)missing.push(readiness.replaceAll('_',' ').toLowerCase());
    const stamp=completionTime(data.checks,e.id,!missing.length?data.updatedAt:undefined,start);
    if(time<start){
      upcoming.push(title+' · '+(missing.length?'complete before ':'ready for ')+clock.format(start));
    }else{
      due++;
      if(!held&&stamp&&Date.parse(stamp)<start)passed++;
      else if(!missing.length&&(!stamp||!Number.isFinite(Date.parse(stamp)))){unknownDue++;gaps.push(title+' · completion time unconfirmed');}
      else gaps.push(title+' · started '+clock.format(start)+' · '+(missing.length?'missing '+missing.join(', '):'completed too late'));
    }
    const end=at(date,e.end);
    if(!end||time<(end<start?end+86400000:end)){pendingWork=true;if(!end)missingPlan=true;continue;}
    const plans=data.eventPlans?.filter(p=>p.eventId===e.id);
    const tasks=plans?.length===1?plans[0].departmentWork:null;
    if(!Array.isArray(tasks)){missingPlan=true;continue;}
    // Invitations and promotions already earn points in the weekly report.
    const required=occurrenceWork(e,tasks).filter(t=>t.executionRequired!==false&&eventStage(e,t)!=='after'&&!/invit|promot|check.?in|announce/i.test(t.task));
    if(required.some(r=>!r.id||!['DONE','OPEN','BLOCKED'].includes(r.status))||new Set(required.map(t=>t.id)).size!==required.length){missingPlan=true;continue;}
    const completed=required.filter(t=>t.status==='DONE').length;
    total+=required.length;done+=completed;
    if(completed<required.length)work.push(title+' · '+(required.length-completed)+' tasks open');
  }
  const empty=events.length?'PENDING':'NA';
  const kind=events.every(e=>e.type==='EVENT')?'Event':events.every(e=>e.type==='ACTIVITY')?'Activity':'Event and activity';
  const label=events.length===1?kind+' preflight':kind+' preflights';
  base('preflight',label,unknownDue?'UNCONFIRMED':due?passed/due:empty,
    [due?passed+'/'+due+' ready on time':'',...gaps,...upcoming].filter(Boolean).join(' · ')||'No events scheduled',events.length,
    !unknownDue&&due?{missed:due-passed,due}:undefined);
  base('execution','Event execution',missingPlan||unknownDue?'UNCONFIRMED':total?done/total:pendingWork?'PENDING':'NA',
    [total?done+'/'+total+' required tasks done':'',...work,missingPlan||unknownDue?'Plan or time unconfirmed':pendingWork?'More due after the event':''].filter(Boolean).join(' · ')||'No execution tasks due',
    undefined,!missingPlan&&!unknownDue&&total?{missed:total-done}:undefined);
  return items;
}
