import {beforeEach,expect,it,vi} from 'vitest';
import {attendance} from '@/domain/ops-attendance';
import {templateScope,editChecklist,dailyGroups,dailyScope,dailyView,markDaily,type DailyLog} from '@/domain/ops-day';
import {GET,POST} from '@/app/api/operations/ops/route';
import {BUSINESS_PLAN_PROPERTY as property} from '@/domain/business-plan';
import {opsOwner,opsPeople,managers,personal,weekStart,weekStats,identifyManager,updateVisit,type Log} from '@/domain/ops-visits';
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
it('reports only attendance to the bound owner and never includes evidence or account ids',async()=>{
 const suffix='?summary&attendance';
 expect((await get(suffix)).status).toBe(403);
 const started=await (await post({kind:'start',revision:0,notes:'restricted'})).json();
 const {start,personId}=started.visits[0];
 login('other','Owner');
 expect((await get(suffix)).status).toBe(403);
 login('only','Owner');
 expect((await get('?attendance')).status).toBe(403);
 const res=await get(suffix);
 expect(res.headers.get('cache-control')).toContain('no-store');
 expect((await res.json()).visits).toEqual([{start,personId}]);
 expect((await (await get('?summary')).json()).visits[0].notes).toBe('restricted');
 const bad=docs.get('ops-visits-v1:'+property+':'+personId)!;
 bad.state.visits[0].end='invalid';
 expect((await get(suffix)).status).toBe(503);
});
it('groups multiple check-ins by local day, counts distinct people, and excludes open visits from time',()=>{
 const today='2026-12-22',yesterday='2026-12-21';
 const log={today,visits:[
  {personId:a.personId,start:'2026-12-22T05:30:00Z',end:'2026-12-22T06:35:00Z'},
  {personId:a.personId,start:'2026-12-21T19:00:00Z',end:'2026-12-21T20:00:00Z'},
  {personId:b.personId,start:'2026-12-22T06:00:00Z'},
  {personId:opsOwner.personId,start:'2026-12-20T14:00:00Z',end:'2026-12-20T14:30:00Z'},
 ]};
 const result=attendance(log,yesterday,today);
 expect(result).toMatchObject({open:1,visits:3,minutes:125});
 expect(result.people).toHaveLength(2);
 expect(result.people[0]).toMatchObject({visits:2,days:1,minutes:125});
 expect(result.days[0]).toMatchObject({date:today,rows:[{arrival:'00:00',departure:''}]});
 expect(result.days[1].rows.map(v=>v.arrival)).toEqual(['13:00','23:30']);
 expect(result.days[1].rows[1]).toMatchObject({endDate:today,departure:'00:35'});
 expect(attendance(log,yesterday,today,a.personId).days[0].rows).toHaveLength(0);
 expect(attendance(log,today,today)).toMatchObject({open:1,minutes:0,visits:1});
 expect(()=>attendance(log,today,yesterday)).toThrow();
 expect(()=>attendance(log,yesterday,'2026-12-23')).toThrow();
 expect(()=>attendance(log,'2026-02-29',today)).toThrow();
 expect(()=>attendance(log,'2024-01-01',today)).toThrow();
});
it('lets only the linked Juliette account participate without granting the private summary',async()=>{
 const jules={id:'person-jules',authUserId:'linked-jules',active:true};
 const allow=(links:typeof people)=>db.fields.mockImplementation(async key=>({state:key==='tools'?{people:[...people,...links]}:{version:1,ownerUserId:'only',propertyId:property}}));
 allow([jules]);
 login('linked-jules','Owner');
 expect((await get('?access')).status).toBe(200);
 for(const suffix of ['?summary','?access&summary','?day=&summary','?summary&photo=example&index=0'])expect((await get(suffix)).status).toBe(403);
 expect(db.batch).not.toHaveBeenCalled();
 const date=(await (await get('?day=')).json()).today;
 expect((await dailyPost(date,'priorities',true,'linked-jules')).status).toBe(200);
 const start=await (await post({kind:'start',revision:0,personId:opsOwner.personId},'linked-jules')).json();
 expect(start.manager).toBe(jules.id);
 const visit=start.visits[0];
 expect(visit).toMatchObject({userId:'linked-jules',personId:jules.id});
 const finish={kind:'finish',visit:visit.id,revision:1,notes:'Private visit',corrected:''};
 expect((await post(finish,'linked-jules')).status).toBe(200);
 expect((await (await get()).json()).visits[0].notes).toBe(finish.notes);
 login('user0');
 expect((await (await get('?day=')).json()).marks.priorities).toBe(jules.id);
 expect((await (await get()).json()).visits).toHaveLength(0);
 login('only','Owner');
 expect((await (await get('?summary')).json()).visits[0].notes).toBe(finish.notes);
 login('other','Owner');
 expect((await get('?access')).status).toBe(403);
 login('linked-jules','General Manager');
 expect((await get('?access')).status).toBe(403);
 login('linked-jules','Owner');
 for(const bad of [[],[{...jules,active:false}],[jules,{...jules,id:'duplicate'}],[jules,{...jules,authUserId:'other'}]]){
  allow(bad);
  expect((await get('?access')).status).toBe(403);
 }
 expect(isAllowedSharedScope('ops-visits-v1:'+property+':'+jules.id)).toBe(false);
});
it('shares a single day with the four managers and bound owner and keeps a record of corrections',async()=>{
 const first=await (await get('?day=')).json(),date=first.today,scope=dailyScope(property,date);
 expect(first.groups).toHaveLength(5);
 expect(isAllowedSharedScope(scope)).toBe(false);
 expect((await dailyPost(date,'priorities',true,'user0')).status).toBe(200);
 login('user1');
 expect((await dailyPost(date,'priorities',false,'user1')).status).toBe(400);
 expect((await dailyPost(date,'coverage',true,'user1')).status).toBe(200);
 login('only','Owner');
 const owner=await (await get('?day=&summary')).json();
 expect(owner.marks).toEqual({priorities:a.personId,coverage:b.personId});
 expect((await dailyPost(date,'event',true,'only')).status).toBe(200);
 login('other','Owner');expect((await get('?day=&summary')).status).toBe(403);
 login('unlinked');expect((await get('?day=')).status).toBe(403);
 login('user0');
 expect((await dailyPost(date,'priorities',false,'user0')).status).toBe(200);
 expect((docs.get(scope)!.state as unknown as DailyLog).changes).toHaveLength(4);
 expect((await (await get('?day=')).json()).marks).toEqual({coverage:b.personId,event:opsOwner.personId});
});
it('rejects invalid dates, old edits, unauthenticated updates and unconfirmed writes',async()=>{
 const {today}=await (await get('?day=')).json();
 expect((await get('?day=2026-02-31')).status).toBe(400);
 expect((await get('?day=2999-01-02')).status).toBe(400);
 expect((await dailyPost('2020-03-01','event',true,'user0')).status).toBe(400);
 expect((await dailyPost(today,'event',true,'user1')).status).toBe(403);
 expect((await dailyPost(today,'fake',true,'user0')).status).toBe(400);
 db.save.mockResolvedValueOnce({ok:false});
 expect((await dailyPost(today,'event',true,'user0')).status).toBe(409);
 db.save.mockResolvedValueOnce({ok:true});
 expect((await dailyPost(today,'event',true,'user0')).status).toBe(409);
});
it('retains the original signatures, applies edits from today and resets marks at 7 am',()=>{
 const early=new Date('2026-12-20T12:59:59Z'),late=new Date('2026-12-20T13:00:00Z');
 const log:DailyLog={version:1,date:'2026-12-19',changes:[]};
 const marked=markDaily(log,a,'private-id',{date:log.date,item:'route',done:true},early);
 const changed=structuredClone(dailyGroups);
 changed[0].items[0].label='New instruction';
 const version=editChecklist(dailyGroups,changed,b,'other',early);
 const after=dailyView(marked,[version],early);
 expect(after.marks).toEqual({});
 expect(after.retired).toEqual([{by:a.personId,label:dailyGroups[0].items[0].label}]);
 expect(JSON.stringify(after)).not.toContain('private-id');
 expect(dailyView({...log,date:'2026-12-18'},[version],early).groups).toEqual(dailyGroups);
 expect(dailyView({...log,date:'2026-12-20'},[version],late)).toMatchObject({today:'2026-12-20',marks:{},groups:version.groups});
 expect(()=>markDaily(log,a,'private-id',{date:log.date,item:'event',done:true},late)).toThrow();
 expect(()=>editChecklist(dailyGroups,[],a,'1',late)).toThrow();
 changed[0].items[0].label=changed[1].items[1].label;
 expect(()=>editChecklist(dailyGroups,changed,a,'1',late)).toThrow();
});
it('prevents stale edits, protects templates and shares additions across OPS accounts',async()=>{
 expect(isAllowedSharedScope(templateScope(property))).toBe(false);
 const {groups,date,edition}=await (await get('?day=')).json();
 const edit=(actor:string)=>POST(new Request(url+'?day='+date,{method:'POST',headers:{origin:'https://test.local','x-ops-user':actor,'content-type':'application/json'},body:JSON.stringify({kind:'edit',groups,date,edition,by:'fake'})}));
 groups[0].items.reverse();
 groups[0].items.push({id:'__proto__',label:'New shared check'});
 await dailyPost(date,'route',true,'user0');
 login('only','Owner');
 const res=await edit('only');expect(res.status).toBe(200);
 const edited=await res.json();
 expect(edited.marks.route).toBe(a.personId);
 expect(edited.edited.by).toBe(opsOwner.personId);
 const id=edited.groups[0].items[2].id;
 expect(id).not.toBe('__proto__');
 login('user1');expect((await edit('user1')).status).toBe(409);
 expect((await dailyPost(date,id,true,'user1')).status).toBe(200);
 login('other','Owner');expect((await edit('other')).status).toBe(403);
 login('user0','Reception');expect((await edit('user0')).status).toBe(403);
});
it('uses only four distinct linked active managers and protects all scopes',()=>{
 expect(managers).toHaveLength(4);
 expect(opsPeople).toHaveLength(6);
 expect(managers.some(m=>String(m.personId)==='person-jules')).toBe(false);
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
 const start=await (await post({kind:'start',revision:0,personId:a.personId},'only')).json();
 expect(start.manager).toBe(opsOwner.personId);
 const v=start.visits[0];
 const finish={kind:'finish',visit:v.id,revision:1,checks:v.checks,notes:'Private',corrected:''};
 expect((await (await post(finish,'only')).json()).visits[0]).toMatchObject({userId:'only',endUserId:'only',notes:'Private'});
 login('user0');
 expect((await (await get()).json()).visits).toHaveLength(0);
 expect((await get('?summary')).status).toBe(403);
});
it('rejects stale drafts, changed accounts, cross-origin submissions, duplicate starts and retired assignment submissions',async()=>{
 const data={kind:'start',revision:0};
 expect((await post(data,'user1')).status).toBe(403);
 expect((await post(data,'user0','https://invalid.local')).status).toBe(403);
 const r=await post(data);expect(r.status).toBe(200);
 const v=(await r.json()).visits[0];
 expect((await post(data)).status).toBe(409);
 expect((await post({...data,revision:1})).status).toBe(400);
 const save={kind:'save',revision:1,visit:v.id,checks:v.checks,notes:'Private',corrected:''};
 expect((await post({...save,kind:'finish',checks:[{...v.checks[0],action:'needs a date'}]})).status).toBe(400);
 expect((await post(save)).status).toBe(200);
 expect((await (await get()).json()).visits[0].notes).toBe('Private');
 login('user1');expect(JSON.stringify(await (await get()).json())).not.toContain('Private');
 expect((await get('?photo='+v.id+'&index=0')).status).toBe(404);
});
it('saves private field notes and closes visits without creating or changing tasks',()=>{
 const now=new Date('2026-12-21T05:30:00Z');
 const log=updateVisit({version:1,personId:a.personId,visits:[]},a,'user0',{kind:'start',notes:'Lobby quiet'},now);
 const [v]=log.visits;
 expect(v.notes).toBe('Lobby quiet');
 const payload={kind:'finish',visit:v.id,notes:'Private field',corrected:'Replaced bulb'};
 expect(()=>updateVisit(log,a,'user0',{...payload,action:'Legacy action'},now)).toThrow();
 expect(()=>updateVisit(log,a,'user0',{...payload,checks:[{action:'Old tab',owner:b.personId,due:'2026-12-22'}]},now)).toThrow();
 expect(()=>updateVisit(log,b,'user1',payload,now)).toThrow();
 const done=updateVisit(log,a,'user0',payload,new Date('2026-12-21T07:00:00Z'));
 expect(done.visits[0]).toMatchObject({notes:payload.notes,corrected:payload.corrected,endUserId:'user0'});
 const legacy:Log={...done,visits:[{...done.visits[0],checks:[{...v.checks[0],status:'Needs attention',action:'Legacy',owner:b.personId,photo:'original.jpg'}]}]};
 const colleague=personal([legacy,{version:1,personId:b.personId,visits:[]}],b,'user1',0,now);
 expect(colleague.tasks).toEqual([]);
 expect(JSON.stringify(colleague)).not.toMatch(/Legacy|Private field|original.jpg/);
 expect(()=>updateVisit(legacy,b,'user1',{kind:'resolve',visit:v.id,index:0,note:'Done'},now)).toThrow();
 const later=updateVisit(legacy,a,'user0',{kind:'start'},now);
 expect(later.visits[1]).toEqual(legacy.visits[0]);
 const start=weekStart('2026-12-20');
 expect(start).toBe('2026-12-14');
 expect(weekStats(log.visits,start)[0].minutes).toBe(0);
 expect(weekStats(done.visits,start)[0].minutes).toBe(90);
 expect(weekStats(done.visits,'2026-12-21')[0].rows).toHaveLength(0);
});
it('keeps retired instructions in history only and never moves a check to a new instruction',()=>{
 const now=new Date('2026-12-21T15:00:00Z');
 const log:DailyLog={version:1,date:'2026-12-20',changes:[{item:'next',label:'Old wording',done:true,by:a.personId,userId:'user0',at:'2026-12-20T14:00:00Z'}]};
 expect(dailyView(log,[],now).marks.next).toBe(a.personId);
 const today=dailyView({...log,date:'2026-12-21'},[],now);
 expect(JSON.stringify(today.groups)).not.toMatch(/follow.up|hand ?over|due time/i);
 expect(today.marks).toEqual({});
 expect(today.retired).toEqual([{by:a.personId,label:'Old wording'}]);
});
it('refuses old requests to resolve another person’s action without saving anything',async()=>{
 expect((await post({kind:'resolve',from:b.personId,visit:'old',revision:0})).status).toBe(400);
 expect(db.save).not.toHaveBeenCalled();
});
