import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const deps=vi.hoisted(()=>({access:vi.fn(),actor:vi.fn(),tools:vi.fn(),commit:vi.fn(),fields:vi.fn()}));
vi.mock('next/server',()=>({after:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:deps.access}));
vi.mock('@/server/house-store',()=>({readScheduleActivityDocument:deps.tools,commitEventBoard:deps.commit,readSharedDocumentFields:deps.fields}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:deps.actor,withHumanAttribution:(fn:unknown)=>fn}));
vi.mock('@/server/event-readiness-three-s',()=>({syncEventReadinessThreeSIfActivated:vi.fn()}));
import {GET,PATCH} from '@/app/api/events/board/route';

const date='2026-12-29',id='weekly';
const event={id,title:'Weekly quiz',type:'EVENT',date,start:'20:00',end:'02:00',owner:'Event Lead',location:'Bar',status:'PUBLISHED',guestFacing:true};
const state={calendarEvents:[event],eventPlans:[],people:[{id:'p',authUserId:'u',name:'Demo',active:true}]};
const at=new Date(date+'T09:00:00-06:00');
const endpoint='https://houseos.invalid/api/events/board';
const permissions=(...permissions:string[])=>deps.access.mockResolvedValue({user:{id:'u'},profile:{permissions}});
const post=(body:object={})=>PATCH(new Request(endpoint,{method:'PATCH',body:JSON.stringify({kind:'change',action:'party',lead:'p',reason:'Supplier changed',start:'21:00',end:'01:00',location:'Courtyard',revision:35,id,date,confirmed:true,...body})}));
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');
 permissions('TOOLS_CALENDAR','EVENT_CREATE','EVENT_EDIT','EVENT_PUBLISH');
 deps.actor.mockResolvedValue({actorUserId:'u',actorName:'Demo'});
 deps.tools.mockResolvedValue({revision:35,state});deps.commit.mockResolvedValue({ok:true});
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});

describe('calendar changes use authoritative state and a single audited write',()=>{
 it('ignores client supplied plan, audit and actor data',async()=>{
  const result=await post({actorName:'Fake',state:{},title:'Fake',plan:{status:'DONE'}});
  expect(result.status).toBe(200);
  const {replacementId}=await result.json();
  expect(deps.commit).toHaveBeenCalledOnce();
  const [writes,audit]=deps.commit.mock.calls[0];
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({scope:'tools',expectedRevision:35});
  expect(writes[0].state.calendarEvents[1]).toMatchObject({id:replacementId,title:'Emergency Mexican Party',type:'EVENT',eventLeadPersonId:'p'});
  expect(writes[0].state.calendarEvents[0]).toMatchObject({id,status:'ARCHIVED',cancellation:{by:'Demo',replacementId}});
  expect(audit).toMatchObject({actor:'Demo',entityId:id,eventType:'EVENT_CALENDAR_CHANGED',payload:{replacementId,reason:'Supplier changed',beforeRevision:35}});
 });
 it('fails closed on a stale read or concurrent update and never retries a write',async()=>{
  expect((await post({revision:3})).status).toBe(409);expect(deps.commit).not.toHaveBeenCalled();
  deps.commit.mockResolvedValue({ok:false});
  expect((await post()).status).toBe(409);expect(deps.commit).toHaveBeenCalledOnce();
 });
 it('requires calendar publishing authority and separately checks creation',async()=>{
  permissions('EVENTS_VIEW','EVENT_CHECKLIST_EXECUTE');
  expect((await post({action:'cancel'})).status).toBe(403);
  permissions('TOOLS_CALENDAR','EVENT_EDIT','EVENT_PUBLISH');
  expect((await post()).status).toBe(403);expect(deps.commit).not.toHaveBeenCalled();
  expect((await post({action:'cancel'})).status).toBe(200);
 });
 it('signals an open Event Command screen when its event has been replaced',async()=>{
  deps.fields.mockResolvedValue({state:{...state,calendarEvents:[{...event,status:'ARCHIVED',cancellation:{reason:'Cancelled'}}]}});
  const response=await GET(new Request(endpoint+'?'+new URLSearchParams({id,date})));
  expect(response.status).toBe(409);expect(await response.json()).toMatchObject({ok:false,moved:true});
 });
});
