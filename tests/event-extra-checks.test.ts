import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {briefingKey,checkLabels,type BriefRecord} from '@/domain/event-board';
import {changeEventCheck,hasPendingExtraChecks} from '@/domain/event-extra-checks';
import {programmingScope,programmingCheckKeys,programmingWriteError} from '@/domain/frontdesk-programming';
import {completionTime,deskHoldError,reconcileDeskChecks,timedProgramming,visibleProgramming} from '@/domain/preflight-timing';
import {scoreProgramming} from '@/domain/house-score-programming';
import {moveChecks} from '@/server/calendar-moves';
import type {CalendarEvent,ToolsState} from '@/domain/tools';
import type {SharedDocument} from '@/server/house-store';

const deps=vi.hoisted(()=>({access:vi.fn(),current:vi.fn(),commit:vi.fn(),tools:vi.fn(),fields:vi.fn(),actor:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:deps.access}));
vi.mock('@/server/house-store',()=>({
 getSharedDocumentRaw:deps.current,readScheduleActivityDocument:deps.tools,readSharedDocumentFields:deps.fields,commitEventBoard:deps.commit,
}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:deps.actor,withHumanAttribution:(fn:unknown)=>fn}));
vi.mock('@/server/event-readiness-three-s',()=>({syncEventReadinessThreeSIfActivated:vi.fn()}));
import {PATCH} from '@/app/api/events/board/route';

const date='2026-12-31',scope=programmingScope(date),id='concert';
const event:CalendarEvent={id,date,title:'Concert',type:'EVENT',location:'Bar',start:'20:00',end:'23:00',status:'PUBLISHED',guestFacing:true,owner:'Assigned person'};
const state={calendarEvents:[event],people:[],eventPlans:[{eventId:id,status:'PUBLISHED',departmentWork:[
 {id:'plan',task:'Set up',department:'Operations',owner:'Assigned person',phase:'BEFORE',status:'DONE'},
]}]} as unknown as ToolsState;
const now=new Date('2026-12-31T19:00:00-06:00');
const stamp={at:now.toISOString(),by:'Synthetic planner',note:''};
const fixed=Object.fromEntries(programmingCheckKeys.map(key=>[id+':'+key,key!=='readiness']));
const complete={...fixed,[id+':readiness']:true};
const initial={id:'extra-1',label:'Microphone checked',added:stamp};
const added={extraChecks:[initial]};
const saved=(brief:BriefRecord):Record<string,unknown>=>({...fixed,[briefingKey]:{[id]:brief}});
const record=(doc:Record<string,unknown>)=>(doc[briefingKey] as Record<string,BriefRecord>)[id];
const patch=(props:Record<string,unknown>)=>PATCH(new Request('https://houseos.invalid/api/events/board',{
 method:'PATCH',body:JSON.stringify({id,date,revision:6,...props})
}));
const change=(props:Record<string,unknown>)=>changeEventCheck(added,props,stamp,()=> 'generated-id');
const lastSaved=()=>deps.commit.mock.calls.at(-1)![0].find((r:{scope:string})=>r.scope===scope).state as Record<string,unknown>;
const setDoc=(doc:Record<string,unknown>)=>deps.current.mockResolvedValue({state:doc,revision:6,scope});

beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');
 deps.access.mockResolvedValue({user:{id:'u',userCode:'83'},profile:{permissions:['EVENT_EDIT','EVENT_PUBLISH','EVENTS_VIEW'],properties:['8335835769864192']}});
 deps.actor.mockResolvedValue({actorUserId:'u',actorName:stamp.by});
 deps.tools.mockResolvedValue({state,revision:10});
 deps.fields.mockResolvedValue({state:{eventPreflight:{}},revision:2});
 deps.commit.mockResolvedValue({ok:true});
 setDoc(saved(added));
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});

describe('event-specific Go checks',()=>{
 it('trims labels and rejects duplicates, invalid updates and attempts to edit standard checks',()=>{
  const result=change({op:'add',label:'   Additional   check '});
  expect(result).toMatchObject({checks:[initial,{label:'Additional check',id:'generated-id'}]});
  for(const label of ['',null,' '.repeat(5),'a'.repeat(161),'microphone   CHECKED',...Object.values(checkLabels)])
   expect(change({op:'add',label})).toHaveProperty('error');
  for(const op of ['remove','tick'])expect(change({op,checkId:'brief',done:true})).toHaveProperty('error');
  expect(change({op:'tick',checkId:'extra-1',done:'yes'})).toHaveProperty('error');
  expect(change({op:'anything'})).toHaveProperty('error');
  expect(hasPendingExtraChecks({})).toBe(false);
  expect(hasPendingExtraChecks(added)).toBe(true);
 });

 it('rejects a stale change, unauthorized edit, and a Go with outstanding requirements',async()=>{
  expect((await patch({kind:'extra',op:'remove',checkId:'extra-1',revision:5})).status).toBe(409);
  expect((await patch({kind:'decision',value:'GO',extraChecks:[]})).status).toBe(409);
  deps.access.mockResolvedValue({user:{id:'u'},profile:{permissions:['EVENTS_VIEW']}});
  expect((await patch({kind:'extra',op:'remove',checkId:'extra-1'})).status).toBe(403);
  expect(deps.commit).not.toHaveBeenCalled();
 });

 it('uses the server actor and id, checks every gate, reopens on changes and keeps the original fixed checks',async()=>{
  const old=timedProgramming(scope,{},undefined,complete,[event],now);
  setDoc({...old,[briefingKey]:{[id]:{decision:{...stamp,value:'GO'}}}});
  const response=await patch({kind:'extra',op:'add',label:initial.label,added:{by:'forged'},checkId:'forged',done:true});
  expect(response.status).toBe(200);
  const addedDoc=lastSaved(),newRow=record(addedDoc).extraChecks![0];
  expect(record(addedDoc).decision).toBeUndefined();
  expect(newRow.added).toEqual(stamp);
  expect(newRow.id).not.toBe('forged');
  expect(newRow.done).toBeUndefined();
  expect(visibleProgramming(addedDoc)).toEqual(fixed);
  expect(completionTime(addedDoc,id)).toBeUndefined();
  setDoc(addedDoc);
  const toggle={kind:'extra',op:'tick',checkId:newRow.id};
  expect((await patch({...toggle,done:true,by:'forged',at:'1990-01-01'})).status).toBe(200);
  const checked=lastSaved();
  expect(record(checked).extraChecks![0].done).toEqual(stamp);
  expect(completionTime(checked,id)).toBeUndefined();
  setDoc(checked);
  expect((await patch({kind:'decision',value:'GO'})).status).toBe(200);
  const ready=lastSaved();
  expect(completionTime(ready,id)).toBe(stamp.at);
  expect(visibleProgramming(ready)).toEqual(complete);
  const result=scoreProgramming(date,new Date('2026-12-31T20:01:00-06:00'),{...state,checks:ready,readiness:{}})[0];
  expect(result).toMatchObject({credit:1,preflightCount:1});
  setDoc(ready);
  expect((await patch({...toggle,done:false})).status).toBe(200);
  const reopened=lastSaved();
  expect(record(reopened).extraChecks![0].done).toBeUndefined();
  expect(record(reopened).extraChecks![0].reopened).toEqual(stamp);
  expect(record(reopened).decision).toBeUndefined();
  expect(completionTime(reopened,id)).toBeUndefined();
  expect(visibleProgramming(reopened)).toEqual(fixed);
 });

 it('records removal in the audit and never clears a No-Go without an explicit decision',async()=>{
  const decision={...stamp,value:'NO GO' as const,note:'Waiting on supplier'};
  setDoc(saved({...added,decision}));
  expect((await patch({kind:'extra',op:'remove',checkId:initial.id,label:'forged'})).status).toBe(200);
  expect(record(lastSaved())).toEqual({decision,extraChecks:[]});
  expect(deps.commit.mock.calls[0][1].payload.extraCheck).toEqual({op:'remove',checkId:initial.id,label:initial.label,done:false});
  expect(visibleProgramming(lastSaved())).toEqual(fixed);
 });

 it('prevents a Front Desk override and keeps internal stamps out of the public boolean payload',()=>{
  const previous=saved(added);
  const tampered=timedProgramming(scope,previous,undefined,{...complete,[briefingKey]:{}},[event],now);
  expect(completionTime(tampered,id)).toBeUndefined();
  expect(record(tampered)).toEqual(added);
  expect(deskHoldError(previous,tampered)).toContain('event-specific');
  expect(reconcileDeskChecks(previous,tampered)).toBe(false);
  expect(programmingWriteError(scope,fixed,{...fixed,[briefingKey]:{}},[event])).toBeTruthy();
  const checked={extraChecks:[{...initial,done:stamp}]};
  expect(reconcileDeskChecks(saved(checked),{...complete})).toBe(false);
  const confirmed=saved({...checked,decision:{...stamp,value:'GO'}});
  const edited:Record<string,unknown>={...complete,[id+':brief']:false};
  expect(reconcileDeskChecks(confirmed,edited)).toBe(true);
  expect(record(edited)).toEqual(checked);
  expect(edited[id+':readiness']).toBe(false);
 });

 it('moves the saved checks with this event only and preserves earlier evidence frozen at start',async()=>{
  const docs=new Map([[scope,{state:saved(added),revision:6} as SharedDocument]]);
  const [from,to]=moveChecks([{id,from:date,to:'2027-01-01'}],docs,state);
  if(!('state' in from&&'state' in to))throw Error('Both dates should change');
  expect(record(from.state!)).toBeUndefined();
  expect(record(to.state!)).toEqual(added);
  const old=timedProgramming(scope,{},undefined,complete,[event],now);
  setDoc({...old,[briefingKey]:{[id]:{decision:{...stamp,value:'GO'}}}});
  vi.setSystemTime(new Date('2026-12-31T20:15:00-06:00'));
  expect((await patch({kind:'extra',op:'add',label:initial.label})).status).toBe(200);
  expect(completionTime(lastSaved(),id)).toBe(stamp.at);
  expect(record(lastSaved()).decision).toBeUndefined();
 });
});
