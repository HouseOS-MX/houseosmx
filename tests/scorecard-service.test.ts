import {it,expect} from 'vitest';
import {birthdayCare,readiness,reviewSpread,serviceCases} from '@/domain/scorecard-service';
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from '@/domain/turnover-acceptance';
import type {GuestCase} from '@/domain/types';

const d='2026-03-03',dates=[d],at=d+'T19:00:00Z',late=d+'T19:01:00Z',next='2026-03-04T20:00:00Z';
const testCase={id:'a',category:'Complaint',time:at,status:'OPEN',guest:'private',detail:'private'};
const read=(...cases:unknown[])=>serviceCases(cases as GuestCase[],dates);
it('counts explicit recovery separately from desk closure and ignores automatic and unrelated cases',()=>{
  const desk={...testCase,status:'RESOLVED',caseClosure:{at,actorId:'staff',outcome:'HANDLED_AT_DESK'}};
  const result=read(desk,{...desk,id:'b',guestOutcome:'RECOVERED',caseClosure:{at,actorId:'staff',outcome:'GUEST_CONFIRMED_RECOVERY'}},
    {...desk,id:'c',propertyId:'other'},{...desk,id:'d',noShow:{}},{...desk,id:'e',time:next,caseClosure:{...desk.caseClosure,at:next}});
  expect(result?.recovery).toEqual({met:1,total:2});
  expect(JSON.stringify(result)).not.toContain('private');
  expect(read(testCase)?.recovery.total).toBe(0);
});
const entry=(type:string,when:string,extra={})=>({action:type,at:when,from:{status:'OPEN'},to:{status:'OPEN'},request:JSON.stringify({type,...extra})});
it('counts promised deadlines on Mexico City dates including late and repeated attempts',()=>{
  const first=entry('MARK_OPERATIONAL_RESTORED',at,{followUpDue:at});
  const attempt=entry('COMPLETE_FOLLOW_UP',late,{outcome:'NOT_RECOVERED',nextFollowUpDue:'2026-03-04T04:00:00Z'});
  const final=entry('COMPLETE_FOLLOW_UP','2026-03-04T04:00:00Z',{outcome:'RECOVERED'});
  expect(read({...testCase,lifecycleHistory:[first,attempt,final]})?.followUp).toEqual({met:1,total:2});
  expect(read({...testCase,lifecycleHistory:[first]})?.followUp).toEqual({met:0,total:1});
  expect(read({...testCase,lifecycleHistory:[attempt]})?.followUp).toBeNull();
  expect(read(testCase)?.followUp?.total).toBe(0);
});
it('counts an explicit reopening once regardless of category similarities',()=>{
  const event={...entry('REOPEN_CASE',at),from:{status:'RESOLVED'}};
  expect(read({...testCase,lifecycleHistory:[event,event]},{...testCase,id:'b'})?.reopened).toBe(1);
});
it('keeps preferences, late discoveries, pending decisions and duplicate linked plans separate',()=>{
  const row=(status:string)=>({kind:'BIRTHDAY',birthdayDate:d,status,completion:{disposition:status}});
  expect(birthdayCare([row('COMPLETED'),row('PREFERS_NO_ATTENTION'),row('MISSED'),row('LATE_DISCOVERY'),row('AWAITING_APPROVAL'),
    {...row('COMPLETED'),celebrationForKey:'parent'},{...row('COMPLETED'),propertyId:'elsewhere'}] as never,dates))
    .toEqual({met:2,total:3,pending:1,declined:1,late:1});
});
it('requires the right turnover, room, full acceptance and time and preserves unknown coverage',()=>{
  const row={roomID:'r',workId:'turnover-'+d+'-r',occupiedAt:at},now=new Date(next);
  const event={...row,verifiedAt:at,verifier:'staff',status:'VERIFIED',acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,
    acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id)};
  const map=new Map([[d,[row,{...row,roomID:'x',occupiedAt:undefined}]]]);
  expect(readiness(map,[event,event],now)).toEqual({dates,met:1,total:1});
  expect(readiness(map,[{...event,verifiedAt:late},{...event,workId:'other'},{...event,roomID:'other'}],now)?.met).toBe(0);
  expect(readiness(map,[{...event,acceptanceCriteria:[]}],now)).toBeNull();
  expect(readiness(new Map(),[],now)).toBeNull();
});
it('ignores a next-day duplicate after midnight but preserves the new turnover and its own pass',()=>{
  const day='2026-03-04',now=new Date(next),roomID='unit';
  const original={roomID,workId:'turnover-'+d+'-unit',occupiedAt:'2026-03-04T06:55:00Z'};
  const duplicate={...original,workId:'turnover-'+day+'-unit'};
  const afternoon={...duplicate,occupiedAt:next};
  const pass={roomID,workId:afternoon.workId,verifiedAt:'2026-03-04T19:59:00Z',verifier:'staff',status:'VERIFIED',
    acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id)};
  const history=new Map([[d,[duplicate,original]],[day,[afternoon]]]);
  expect(readiness(history,[pass],now)).toEqual({met:1,total:2,dates:[d,day]});
  expect(readiness(new Map([[d,[original,duplicate]]]),[pass],now)).toEqual({met:0,total:1,dates:[d]});
  expect(readiness(new Map([[day,[afternoon]]]),[pass],now)).toEqual({met:1,total:1,dates:[day]});
  expect(readiness(new Map([[day,[afternoon,{...afternoon,workId:afternoon.workId+'-again'}]]]),[pass],now)?.total).toBe(2);
});
it('uses individual scores including threshold boundaries and never estimates from totals',()=>{
  expect(reviewSpread([{count:4,ratings:[7.9,8,9,10]},{count:0}])).toEqual({total:4,excellent:2,poor:1});
  expect(reviewSpread([{count:1}])).toBeNull();
  expect(reviewSpread([{count:null}])).toBeNull();
});
