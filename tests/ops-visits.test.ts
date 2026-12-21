import {beforeEach,expect,it,vi} from 'vitest';
import {dailyScope,dailyView,markDaily,type DailyLog} from '@/domain/ops-day';
import {GET,POST} from '@/app/api/operations/ops/route';
import {BUSINESS_PLAN_PROPERTY as property} from '@/domain/business-plan';
import {managers,personal,weekStart,weekStats,identifyManager,updateVisit,type Log} from '@/domain/ops-visits';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
const db=vi.hoisted(()=>({auth:vi.fn(),fields:vi.fn(),batch:vi.fn(),read:vi.fn(),save:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:db.auth}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:db.fields,getSharedDocumentsRaw:db.batch,getSharedDocumentRaw:db.read,saveSharedDocument:db.save}));
vi.mock('@/server/evidence-store',()=>({storeEvidence:vi.fn(),readEvidence:vi.fn()}));
const [a,b,c]=managers;
const people=managers.map((m,i)=>({id:m.personId,authUserId:'user'+i,active:true}));
const docs=new Map<string,{state:Log;revision:number}>();
const url='https://test.local/api/operations/ops';
const dailyPost=(date:string,item:string,done:boolean,actor:string)=>POST(new Request(url+'?day='+date,{method:'POST',headers:{origin:'https://test.local','x-ops-user':actor,'content-type':'application/json'},body:JSON.stringify({date,item,done,by:'fake'})}));
const get=(suffix='')=>GET(new Request(url+suffix));
const post=(body:object,actor='user0',origin='https://test.local')=>POST(new Request(url,{method:'POST',headers:{origin,'content-type':'application/json','x-ops-user':actor},body:JSON.stringify(body)}));
function login(id:string,role='General Manager'){
 db.auth.mockResolvedValue({user:{id,active:true,role},profile:{properties:[property],permissions:['HOUSE_OVERVIEW_VIEW','OPERATIONS_VIEW']}});
}
beforeEach(()=>{
 docs.clear();vi.resetAllMocks();login('user0');
 db.fields.mockImplementation(async key=>({state:key==='tools'?{people}:{version:1,ownerUserId:'only',propertyId:property}}));
 db.batch.mockImplementation(async()=>docs);
 db.read.mockImplementation(async key=>docs.get(key));
 db.save.mockImplementation(async(key,state,revision)=>{
  if((docs.get(key)?.revision??0)!==revision)return {ok:false};
  docs.set(key,{state,revision:revision+1});return {ok:true};
 });
});
it('shares a single day with the four managers and bound owner and keeps a record of corrections',async()=>{
 const first=await (await get('?day=')).json(),date=first.today,scope=dailyScope(property,date);
 expect(first.team).toHaveLength(4);
 expect(isAllowedSharedScope(scope)).toBe(false);
 expect((await dailyPost(date,'handover',true,'user0')).status).toBe(200);
 login('user1');
 expect((await dailyPost(date,'handover',false,'user1')).status).toBe(400);
 expect((await dailyPost(date,'coverage',true,'user1')).status).toBe(200);
 login('only','Owner');
 const owner=await (await get('?day=&summary')).json();
 expect(owner.marks).toEqual({handover:a.personId,coverage:b.personId});
 expect((await dailyPost(date,'event',true,'only')).status).toBe(403);
 login('other','Owner');expect((await get('?day=&summary')).status).toBe(403);
 login('unlinked');expect((await get('?day=')).status).toBe(403);
 login('user0');
 expect((await dailyPost(date,'handover',false,'user0')).status).toBe(200);
 expect((docs.get(scope)!.state as unknown as DailyLog).changes).toHaveLength(3);
 expect((await (await get('?day=')).json()).marks).toEqual({coverage:b.personId});
});
it('rejects invalid dates, old edits, unauthenticated updates and unconfirmed writes',async()=>{
 const {today}=await (await get('?day=')).json();
 expect((await get('?day=2026-02-31')).status).toBe(400);
 expect((await get('?day=2999-01-02')).status).toBe(400);
 expect((await dailyPost('2020-03-01','next',true,'user0')).status).toBe(400);
 expect((await dailyPost(today,'next',true,'user1')).status).toBe(403);
 expect((await dailyPost(today,'fake',true,'user0')).status).toBe(400);
 db.save.mockResolvedValueOnce({ok:false});
 expect((await dailyPost(today,'next',true,'user0')).status).toBe(409);
 db.save.mockResolvedValueOnce({ok:true});
 expect((await dailyPost(today,'next',true,'user0')).status).toBe(409);
});
it('keeps new days separate at 07:00 local and shares only counts from visits',()=>{
 const early=new Date('2026-12-20T12:59:59Z'),late=new Date('2026-12-20T13:00:00Z');
 const log:DailyLog={version:1,date:'2026-12-19',changes:[]};
 const logs=managers.map((m):Log=>({version:1,personId:m.personId,visits:[]}));
 const original=updateVisit(logs[0],a,'private-id',{kind:'start'},early);
 const v=original.visits[0];
 logs[0]=updateVisit(original,a,'private-id',{kind:'save',visit:v.id,notes:'confidential',corrected:'private',checks:v.checks.map(c=>({...c,status:'Good'}))},early);
 const snapshot=dailyView(log,logs,early);
 expect(snapshot.today).toBe(log.date);
 expect(snapshot.team[0]).toEqual({id:a.personId,count:6,total:6});
 expect(JSON.stringify(snapshot)).not.toMatch(/private|confidential|start|end|photo|checks|userId/);
 expect(dailyView({...log,date:'2026-12-20'},logs,late).team[0].count).toBe(0);
 expect(()=>markDaily(log,a,'private-id',{date:log.date,item:'next',done:true},late)).toThrow();
});
it('uses only four distinct linked active managers and protects all scopes',()=>{
 expect(managers).toHaveLength(4);
 expect(new Set(managers.flatMap(m=>m.items)).size).toBe(24);
 for(const [i,m] of managers.entries()){
  expect(identifyManager(people,'user'+i)).toEqual(m);
  expect(isAllowedSharedScope('ops-visits-v1:'+property+':'+m.personId)).toBe(false);
 }
 expect(identifyManager([...people,people[0]],'user0')).toBeUndefined();
 expect(identifyManager([{...people[0],active:false}],'user0')).toBeUndefined();
});
it('gates private summaries by owner identity and permission before reading visits',async()=>{
 expect((await get('?summary')).status).toBe(403);
 login('other','Owner');expect((await get('?summary')).status).toBe(403);
 login('unlinked');expect((await get()).status).toBe(403);
 login('user0','Reception');expect((await get()).status).toBe(403);
 expect(db.batch).not.toHaveBeenCalled();
 login('only','Owner');expect((await get('?summary')).status).toBe(200);
 expect((await post({kind:'start',revision:0},'only')).status).toBe(403);
});
it('rejects stale drafts, changed accounts, cross-origin submissions, duplicate starts and early checkout',async()=>{
 const data={kind:'start',revision:0};
 expect((await post(data,'user1')).status).toBe(403);
 expect((await post(data,'user0','https://invalid.local')).status).toBe(403);
 const r=await post(data);expect(r.status).toBe(200);
 const v=(await r.json()).visits[0];
 expect((await post(data)).status).toBe(409);
 expect((await post({...data,revision:1})).status).toBe(400);
 const save={kind:'save',revision:1,visit:v.id,checks:v.checks,notes:'Private',corrected:''};
 expect((await post({...save,kind:'finish'})).status).toBe(400);
 expect((await post(save)).status).toBe(200);
 expect((await (await get()).json()).visits[0].notes).toBe('Private');
 login('user1');expect(JSON.stringify(await (await get()).json())).not.toContain('Private');
 expect((await get('?photo='+v.id+'&index=0')).status).toBe(404);
});
it('retains the original check and shares only the assigned task after checkout',()=>{
 const now=new Date('2026-12-21T05:30:00Z');
 const log=updateVisit({version:1,personId:a.personId,visits:[]},a,'user0',{kind:'start'},now);
 const [v]=log.visits;
 const checks=v.checks.map((row,i)=>({...row,status:i?'Good':'Needs attention',note:'Private note'}));
 checks[0].owner=b.personId;checks[0].action='Replace bulb';
 const payload={kind:'finish',visit:v.id,checks,notes:'Private field',corrected:''};
 expect(()=>updateVisit(log,a,'user0',payload,now)).toThrow();
 checks[0].due='2026-12-22';
 const read=(doc:Log)=>personal([doc,{version:1,personId:b.personId,visits:[]}],b,'user1',0,now);
 expect(read(updateVisit(log,a,'user0',{...payload,kind:'save'},now)).tasks).toHaveLength(0);
 const done=updateVisit(log,a,'user0',payload,new Date('2026-12-21T07:00:00Z'));
 expect(read(done).tasks[0].action).toBe('Replace bulb');
 expect(JSON.stringify(read(done))).not.toContain('Private');
 const resolve={kind:'resolve',visit:v.id,index:0,note:'Tested new bulb'};
 expect(()=>updateVisit(done,c,'user2',resolve,now)).toThrow();
 const closed=updateVisit(done,b,'user1',resolve,new Date('2026-12-22T13:00:00Z'));
 expect(read(closed).tasks).toHaveLength(0);
 expect(closed.visits[0].checks[0].action).toBe('Replace bulb');
 expect(()=>updateVisit(closed,b,'user1',resolve,now)).toThrow();
 const start=weekStart('2026-12-20');
 expect(start).toBe('2026-12-14');
 expect(weekStats(log.visits,start)[0].minutes).toBe(0);
 expect(weekStats(closed.visits,start)[0]).toMatchObject({minutes:90,issues:1,resolved:1});
 expect(weekStats(closed.visits,'2026-12-21')[0].rows).toHaveLength(0);
});
