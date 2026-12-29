import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {briefingKey,briefingLimit,briefTeams,captureTeam,type BriefRecord,type BriefView} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import {reconcileDeskChecks,visibleProgramming} from '@/domain/preflight-timing';

const deps=vi.hoisted(()=>({access:vi.fn(),current:vi.fn(),commit:vi.fn(),tools:vi.fn(),fields:vi.fn(),actor:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:deps.access}));
vi.mock('@/server/house-store',()=>({
 getSharedDocumentRaw:deps.current,readScheduleActivityDocument:deps.tools,readSharedDocumentFields:deps.fields,commitEventBoard:deps.commit,
}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:deps.actor,withHumanAttribution:(fn:unknown)=>fn}));
vi.mock('@/server/event-readiness-three-s',()=>({syncEventReadinessThreeSIfActivated:vi.fn()}));
import {GET,PATCH} from '@/app/api/events/board/route';

const date='2026-12-31',scope=programmingScope(date),id='concert',property='8335835769864192';
const event={id,title:'Concert',type:'EVENT',date,start:'20:00',end:'02:00',owner:'Event Lead',location:'Bar',status:'PUBLISHED',guestFacing:true};
const state={
 calendarEvents:[event],
 eventPlans:[{eventId:id,status:'PUBLISHED',departmentWork:[
  {id:'plan',task:'Soundcheck',department:'Operations',owner:'Event Lead',phase:'BEFORE',status:'DONE'},
 ]}],
 people:[{id:'p',authUserId:'u',name:'Host',active:true,phone:'private phone'}],
 scheduleAssignments:[{date,id:'shift',start:'18:00',end:'02:00',status:'PUBLISHED',function:'Activities',position:'Concert',activityId:id,personId:'p'}]
};
const now=new Date('2026-12-31T19:00:00-06:00');
const stamp={at:now.toISOString(),by:'Synthetic planner',note:'Briefing instructions'};
const tools={state,revision:35};
const endpoint='https://houseos.invalid/api/events/board';
const other={teams:{Bar:{...stamp,note:'Another event'}}};
const doc=(record:BriefRecord={},brief=false)=>({
 scope,revision:5,state:{[id+':details']:true,[id+':owner']:true,[id+':guest-impact']:true,[id+':brief']:brief,[briefingKey]:{[id]:record,other}} as Record<string,unknown>
});
let current:ReturnType<typeof doc>;
const patch=(props:Record<string,unknown>)=>PATCH(new Request(endpoint,{method:'PATCH',body:JSON.stringify({id,date,revision:current.revision,...props})}));
const read=async()=>{
 const response=await GET(new Request(endpoint+'?'+new URLSearchParams({id,date})));
 expect(response.status).toBe(200);
 expect(response.headers.get('cache-control')).toContain('no-store');
 return response.json() as Promise<BriefView>;
};
const permissions=(...permissions:string[])=>deps.access.mockResolvedValue({user:{id:'u',userCode:'83'},profile:{permissions,properties:[property]}});
type Write={scope:string;expectedRevision:number;state:Record<string,unknown>};

beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 permissions('EVENT_EDIT','EVENT_PUBLISH','EVENTS_VIEW');
 deps.actor.mockResolvedValue({actorUserId:'u',actorName:stamp.by});
 deps.tools.mockResolvedValue(tools);
 deps.fields.mockImplementation(async scope=>scope==='tools'?tools:{state:{eventPreflight:{}},revision:3});
 current=doc();
 deps.current.mockImplementation(async()=>current);
 deps.commit.mockImplementation(async(writes:Write[])=>{
  const update=writes.find(item=>item.scope===scope);
  if(!update||update.expectedRevision!==current.revision)return {ok:false};
  current={scope,revision:current.revision+1,state:structuredClone(update.state)};
  return {ok:true};
 });
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});

describe('event briefing route',()=>{
 it.each(Object.keys(briefTeams) as (keyof typeof briefTeams)[])('saves instructions independently, confirms and reopens %s',async team=>{
  const note='Timing and setup\n'.padEnd(briefingLimit,'x');
  const draft={kind:'instructions',team,note,by:'forged',at:'1991-02-01'};
  expect((await patch(draft)).status).toBe(200);
  const pending=await read();
  expect(pending.record.instructions?.[team]).toEqual({...stamp,note});
  expect(pending.record.teams?.[team]).toBeUndefined();
  expect(pending.checks.brief).toBe(false);
  expect((await patch({kind:'team',team,done:true})).status).toBe(200);
  const done=await read();
  expect(done.record.instructions?.[team]).toBeUndefined();
  expect(done.record.teams?.[team]).toEqual({...stamp,note});
  expect(done.checks.brief).toBe(team==='Front Desk');
  expect((await patch({...draft,note:'replacement'})).status).toBe(409);
  expect((await patch({kind:'team',team,done:true,note:'overwritten'})).status).toBe(409);
  expect((await patch({kind:'team',team,done:false})).status).toBe(200);
  const reopened=await read();
  expect(reopened.record.instructions?.[team]).toEqual({...stamp,note});
  expect(reopened.record.teams?.[team]).toBeUndefined();
  expect(reopened.checks.brief).toBe(false);
  expect((current.state[briefingKey] as Record<string,BriefRecord>).other).toEqual(other);
  expect(JSON.stringify(reopened)).not.toContain('Another event');
 });

 it('retains the original Activities timestamp on read, independently from Operations, and maps legacy saves to Event Lead',async()=>{
  const legacy={...stamp,at:'2026-12-29T11:00:00Z',by:'Previous lead'};
  const ops={...stamp,note:'Operations plan'};
  current=doc({teams:{Activities:legacy,Operations:ops} as BriefRecord['teams']});
  expect((await read()).record.teams).toEqual({'Event Lead':legacy,Operations:ops});
  expect(deps.commit).not.toHaveBeenCalled();
  expect((await patch({kind:'team',team:'Activities',done:false})).status).toBe(200);
  expect((await read()).record.instructions?.['Event Lead']).toEqual(legacy);
  expect((await patch({kind:'team',team:'Activities',done:true})).status).toBe(200);
  expect((await read()).record.teams).toEqual({'Event Lead':stamp,Operations:ops});
  expect(deps.commit.mock.calls.at(-1)![1].payload.team).toBe('Event Lead');
 });

 it('keeps new provider drafts separate from existing team and event receipts, and can clear only one draft',async()=>{
  current=doc({teams:{Security:stamp},instructions:{DJs:stamp}});
  const body={kind:'instructions',team:captureTeam};
  expect((await patch({...body,note:stamp.note})).status).toBe(200);
  expect((await read()).record.instructions).toEqual({DJs:stamp,[captureTeam]:stamp});
  expect((await patch({...body,note:' '})).status).toBe(200);
  expect((await read()).record).toEqual({teams:{Security:stamp},instructions:{DJs:stamp}});
 });

 it('allows the assigned lead but never grants edit rights based on a published shift or a matching display name',async()=>{
  permissions('EVENTS_VIEW','EVENT_CHECKLIST_EXECUTE');
  const view=await read();
  expect(view.canWrite).toBe(false);
  expect(view.schedule?.matches).toContainEqual({role:'Event Lead',state:'assigned',name:'Host'});
  expect(JSON.stringify(view)).not.toMatch(/private phone|authUserId|scheduleAssignments/);
  const actions=[{kind:'instructions',team:'DJs',note:stamp.note},{kind:'team',team:'DJs',done:true},{kind:'extra',op:'add',label:'Backstage ready'}];
  for(const body of actions)expect((await patch(body)).status).toBe(403);
  expect(deps.commit).not.toHaveBeenCalled();
  deps.tools.mockResolvedValue({...tools,state:{...state,calendarEvents:[{...event,eventLeadPersonId:'p'}]}});
  for(const body of actions)expect((await patch(body)).status).toBe(200);
 });

 it('rejects invalid input, stale edits, mismatched identities and a lost revision race without showing success',async()=>{
  const draft={kind:'instructions',team:'DJs',note:stamp.note};
  for(const body of [{kind:'instructions',team:'DJs'},{...draft,note:42},{...draft,note:'x'.repeat(briefingLimit+1)},{...draft,team:'__proto__'},
   {kind:'team',team:'DJs',done:'yes'},{kind:'extra',op:'add',label:''}])expect((await patch(body)).status).toBe(400);
  expect((await patch({...draft,revision:3})).status).toBe(409);
  expect((await patch({...draft,date:'2027-01-01'})).status).toBe(409);
  deps.actor.mockResolvedValueOnce({actorUserId:'other',actorName:stamp.by});
  expect((await patch(draft)).status).toBe(403);
  expect(deps.commit).not.toHaveBeenCalled();
  deps.commit.mockResolvedValueOnce({ok:false});
  expect((await patch(draft)).status).toBe(409);
  expect((await read()).record.instructions).toBeUndefined();
 });

 it('supports direct confirmation without a draft and recovers saved instructions after a Front Desk edit',async()=>{
  current=doc({instructions:{DJs:stamp}});
  delete current.state[id+':brief'];
  expect((await patch({kind:'team',team:'Front Desk',done:true,note:stamp.note})).status).toBe(200);
  expect((await read()).record.teams?.['Front Desk']).toEqual(stamp);
  const reopened={...visibleProgramming(current.state) as Record<string,unknown>,[id+':brief']:false};
  expect(reconcileDeskChecks(current.state,reopened)).toBe(true);
  current.state=reopened;
  const restored=await read();
  expect(restored.record.teams?.['Front Desk']).toBeUndefined();
  expect(restored.record.instructions).toEqual({DJs:stamp,'Front Desk':stamp});
  expect(restored.checks.brief).toBe(false);
 });

 it('blocks Go until Front Desk and all extra checks pass, and reopens readiness with the team',async()=>{
  const decision={kind:'decision',value:'GO'};
  const team={kind:'team',team:'Front Desk',note:stamp.note};
  expect((await patch({kind:'extra',op:'add',label:'Backstage ready'})).status).toBe(200);
  const initial=await read(),checkId=initial.record.extraChecks![0].id;
  expect((await patch({...team,done:true})).status).toBe(200);
  expect((await patch(decision)).status).toBe(409);
  expect((await patch({kind:'extra',op:'tick',checkId,done:true})).status).toBe(200);
  expect((await patch(decision)).status).toBe(200);
  expect((await read()).record.decision?.value).toBe('GO');
  expect((await patch({...team,done:false})).status).toBe(200);
  const reopened=await read();
  expect(reopened.record.decision).toBeUndefined();
  expect(reopened.checks.readiness).toBe(false);
  expect(reopened.record.instructions?.['Front Desk']).toEqual(stamp);
  expect((await patch(decision)).status).toBe(409);
  expect((await patch({kind:'extra',op:'remove',checkId})).status).toBe(200);
  expect((await read()).record.extraChecks).toEqual([]);
  expect(visibleProgramming(current.state)).not.toHaveProperty(briefingKey);
 });
});
