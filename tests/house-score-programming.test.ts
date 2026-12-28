import {describe,expect,it} from 'vitest';
import {programmingCheckKeys,programmingScope,programmingWriteError} from '@/domain/frontdesk-programming';
import {completionTime,timedProgramming,visibleProgramming} from '@/domain/preflight-timing';
import {scoreProgramming,type ProgramEvidence} from '@/domain/house-score-programming';

const date='2026-12-28',scope=programmingScope(date);
const start=new Date(date+'T18:00:00-06:00');
const before=new Date(start.getTime()-1),after=new Date(start.getTime()+1);
const event={id:'a',title:'Karaoke',type:'ACTIVITY',status:'PUBLISHED',date,start:'18:00',end:'20:00'};
const other={...event,id:'b',title:'Trivia',type:'EVENT',start:'19:00'};
const complete=(id:string)=>Object.fromEntries(programmingCheckKeys.map(key=>[id+':'+key,true]));
const ready=complete(event.id),incomplete={...ready,'a:brief':false};
const write=(at:Date,checks:Record<string,boolean>,previous:unknown={},last?:string)=>
 timedProgramming(scope,previous,last,checks,[event,other],at);
function evidence(checks:Record<string,unknown>,changes:Partial<ProgramEvidence>={}):ProgramEvidence{
 return {calendarEvents:[event] as ProgramEvidence['calendarEvents'],eventPlans:[],checks,readiness:{},...changes};
}
const preflight=(now:Date,data:ProgramEvidence|null)=>scoreProgramming(date,now,data).find(i=>i.key==='preflight')!;

describe('server completion receipts',()=>{
 it('exposes only the original booleans and rejects client-injected receipt data',()=>{
  const saved=write(before,ready);
  expect(visibleProgramming(saved)).toEqual(ready);
  expect(programmingWriteError(scope,visibleProgramming(saved),incomplete,[event])).toBeNull();
  expect(programmingWriteError(scope,{},saved,[event])).toBeTruthy();
  const tampered=timedProgramming(scope,{},undefined,{...saved,...incomplete},[event],after);
  expect(completionTime(tampered,'a')).toBeUndefined();
  expect(completionTime(saved,'a')).toBe(before.toISOString());
  expect(completionTime(write(before,incomplete),'a')).toBeUndefined();
 });
 it('keeps the first complete timestamp when someone edits another event, including a legacy saved list',()=>{
  const both={...ready,...complete('b')};
  for(const previous of [ready,write(before,ready)]){
   const later=write(after,both,previous,before.toISOString());
   expect(completionTime(later,'a')).toBe(before.toISOString());
   expect(completionTime(later,'b')).toBe(after.toISOString());
   expect(visibleProgramming(later)).toEqual(both);
  }
 });
 it('invalidates a pre-start undo and uses the new server time on re-completion',()=>{
  const undone=write(before,incomplete,write(new Date(start.getTime()-3000),ready));
  expect(completionTime(undone,'a')).toBeUndefined();
  const late=write(after,ready,undone);
  expect(completionTime(late,'a')).toBe(after.toISOString());
  expect(preflight(after,evidence(late)).credit).toBe(0);
 });
 it('preserves a timely pass frozen at the start despite a later edit',()=>{
  const reopened=write(after,incomplete,write(before,ready));
  expect(visibleProgramming(reopened)).toEqual(incomplete);
  expect(completionTime(reopened,'a')).toBe(before.toISOString());
  expect(preflight(after,evidence(reopened)).credit).toBe(1);
 });
 it('does not use a frozen receipt to pass a reopened event with a different start',()=>{
  const reopened=write(after,incomplete,write(before,ready));
  const later=[{...event,start:'19:00'}] as ProgramEvidence['calendarEvents'];
  expect(preflight(new Date(date+'T19:00:00-06:00'),evidence(reopened,{calendarEvents:later,updatedAt:after.toISOString()})).credit).toBe(0);
 });
 it('cannot create receipts for other dates, drafts or non-program rows',()=>{
  for(const change of [{date:'2026-12-29'},{status:'DRAFT'},{type:'OTHER'}]){
   const saved=timedProgramming(scope,{},undefined,ready,[{...event,...change}],before);
   expect(completionTime(saved,'a')).toBeUndefined();
  }
 });
});

describe('score at the Mexico City start time',()=>{
 it('waits until start, even one millisecond before, then lists what is missing',()=>{
  expect(preflight(before,evidence(incomplete))).toMatchObject({credit:'PENDING',detail:expect.stringContaining('before 18:00')});
  expect(preflight(start,evidence(incomplete))).toMatchObject({credit:0,detail:expect.stringContaining('Karaoke · started 18:00 · missing brief')});
 });
 it.each([[before,1],[start,0],[after,0]] as const)('checks the actual saved time %s strictly before start',(time,credit)=>{
  const item=preflight(after,evidence(write(time,ready)));
  expect(item.credit).toBe(credit);
  if(!credit)expect(item.detail).toContain('completed too late');
 });
 it('separates event deadlines, counts each due event once and respects active holds',()=>{
  const checks=write(before,ready);
  const calendarEvents=[event,other] as ProgramEvidence['calendarEvents'];
  expect(preflight(after,evidence(checks,{calendarEvents})).credit).toBe(1);
  expect(preflight(new Date(date+'T19:00:00-06:00'),evidence(checks,{calendarEvents})).credit).toBe(0.5);
  expect(preflight(after,evidence(checks,{readiness:{a:'BLOCKER'}}))).toMatchObject({credit:0,detail:expect.stringContaining('blocker')});
 });
 it('distinguishes no events, missing evidence, missing times and a legitimate legacy save',()=>{
  expect(preflight(after,evidence({},{calendarEvents:[]})).credit).toBe('NA');
  expect(preflight(after,evidence(ready,{updatedAt:before.toISOString()})).credit).toBe(1);
  for(const data of [null,evidence(ready),evidence(ready,{updatedAt:'invalid'}),
   evidence({},{calendarEvents:[event,event] as ProgramEvidence['calendarEvents']}),
   evidence({},{calendarEvents:[{...event,start:'TBD'}] as ProgramEvidence['calendarEvents']})]){
   expect(preflight(after,data).credit).toBe('UNCONFIRMED');
  }
 });
});
