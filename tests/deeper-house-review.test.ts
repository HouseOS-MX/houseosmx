import {describe,expect,it} from 'vitest';
import {inspectionWeek,managementReview,repeatedRejections,reviewRow} from '@/domain/deeper-house-review';
import type {ControlQueueItem} from '@/server/control-engine';
import type {Requirement} from '@/domain/requirement';
const now='2026-12-14T17:00:00Z';
const make=(o:Partial<ControlQueueItem>={},alert=true,risk=false,at=now)=>reviewRow({
 requirementId:'alpha',observation:'Example',sourceRef:'ordinary',status:'OPEN',owner:'Desk',
 priority:'NORMAL',requiredOutcome:'Confirm the outcome',deadline:'Not configured',...o
} as ControlQueueItem,alert,risk,at);

describe('Deeper House management review',()=>{
 it('finds risks beyond forty routine items without losing or altering any of them',()=>{
  const work=Array.from({length:80},(_,i)=>make({requirementId:String(i),priority:'HIGH'},false,true));
  const top=make({requirementId:'risk'},true,true);
  const review=managementReview([...work,make(),top]);
  expect(review.decisions).toEqual([top,make()]);
  expect(review.other).toEqual(work);
  expect(review.issues).toEqual([]);
 });
 it('keeps blocked, failed and verification work visible even when housekeeping alerts are paused',()=>{
  const blocked=make({physicalExecutionBlocked:true},false);
  const rejected=make({requirementStatus:'REJECTED'},false);
  const verify=make({status:'WAITING_VERIFICATION',actionableNow:false},false);
  const out=managementReview([verify,blocked,rejected]);
  expect(out.issues).toEqual([blocked,rejected]);
  expect(out.decisions).toEqual([blocked,rejected,verify]);
  expect(out.decisions.some(r=>r.attention||r.atRisk)).toBe(false);
 });
 it('keeps prior bar targets in history at the 7am CDMX boundary, preserving unrelated overdue work',()=>{
  const ref={sourceRef:'bar-revenue-pace:2026-12-13',deadline:'2026-12-14T05:59:00Z'};
  expect(make(ref,true,false,'2026-12-14T12:59:59Z').past).toBe(false);
  const old=make(ref,true,true,'2026-12-14T13:00:00Z');
  const late=make({...ref,sourceRef:'repair'});
  expect(late.overdue).toBe(true);
  expect(managementReview([old,late])).toMatchObject({decisions:[late],retiredTargets:[old]});
  expect(make().overdue).toBe(false);
 });
 it('only counts distinct rejections and never treats standard volume as failure',()=>{
  const row=(id:string,status:string)=>({id,status,policy:{standardId:'fix',standardTitle:'Fix'}} as Requirement);
  const a=row('a','REJECTED'),b=row('b','REJECTED'),c=row('c','VERIFIED');
  expect(repeatedRejections([a,a,c])).toEqual([]);
  expect(repeatedRejections([a,b,c])).toEqual([{title:'Fix',ids:['a','b']}]);
 });
 it('does not equate missing history with a zero or count an incomplete week',()=>{
  const dates=Array.from({length:7},(_,i)=>String(i));
  const week=dates.map(date=>({date,missing:date==='1'?['Room 01']:[]}));
  expect(inspectionWeek(week,dates)).toEqual({total:1,covered:7});
  expect(inspectionWeek(week.slice(1),dates)).toEqual({total:null,covered:6});
  expect(inspectionWeek([{date:'0',missing:null}],dates)).toEqual({total:null,covered:0});
 });
});
