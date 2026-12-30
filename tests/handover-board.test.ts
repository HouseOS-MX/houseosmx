import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile,Permission} from '@/config/access/permissions';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {WorkBoard,WorkItem,WorkRow} from '@/domain/handover-work';
import {boardSummary,projectBoard,workService} from '@/server/handover-board';
import {availableActions,digest,newTask,ownTask,transition,type Actor,type Track} from '@/server/handover-followups';
import type {StoredUser} from '@/server/house-store';

// Boundary doubles only. The real board, authorization checks, state machine,
// ledger decoder, conflict handling and receipt checks run on every request.
const db=vi.hoisted(()=>({
 access:vi.fn(),events:vi.fn(),sources:vi.fn(),read:vi.fn(),save:vi.fn(),
}));
vi.mock('@/server/handover-access',()=>({readHandoverAccess:db.access}));
vi.mock('@/server/handover-events',()=>({readHandoverEvents:db.events}));
vi.mock('@/server/handover-sources',()=>({readHandoverSources:db.sources}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:db.read,saveSharedDocument:db.save}));

const day='2026-12-01', now=day+'T20:00:00Z'; // 14:00 Mexico City
const people=['manager','one','two','outsider'].map(id=>({id,name:'Staff '+id}));
const person=(id:string)=>people.find(p=>p.id===id)!;
const actor=(id:string):Actor=>({
 id:'account-'+id,personId:id,name:person(id).name,manager:id==='manager',
 eligible:new Set(people.map(p=>p.id)),
});
const access=(id:string)=>({
 personId:id,people,eligible:actor(id).eligible,team:id==='manager'?[person('one')]:[],
 issues:[] as string[],onDuty:(_item:WorkItem)=>false,
});
const login=(id:string):StoredUser=>({id:actor(id).id,displayName:person(id).name,role:'Bar',userCode:id,active:true,createdAt:''});
const profile=(...permissions:Permission[]):AccessProfile=>({
 id:'staff',mode:'USER',label:'Staff',properties:[HANDOVER_PROPERTY],
 permissions:['STAFF_OVERVIEW_VIEW','SHIFT_EXECUTION',...permissions],
});
const manager:AccessProfile={...profile(),permissions:'ALL'};
const staff=profile('EVENTS_VIEW','BAR_VIEW');
const deskEvent=(extra:Partial<WorkItem>={}):WorkItem=>({
 id:'event:a:action:stage',source:'Event',title:'Set out glasses',department:'Front Desk',ownerId:null,due:day+'T13:00',
 createdAt:day+'T18:00:00Z',permission:'EVENTS_VIEW',href:'/operations/events/a',...extra,
});
const create={
 action:'create',operationId:'fixture-followup-0001',title:'Check power supply',due:day+'T17:00',recipient:'one',
};
const bookKey=(item:WorkItem)=>digest([HANDOVER_PROPERTY,item.id]);
const names=new Map(people.map(p=>[p.id,p.name]));
const call=(id:string,body?:Record<string,unknown>,date:string|null=null,rights=id==='manager'?manager:staff)=>
 workService(login(id),rights,date,body);
async function board(id:string,date:string|null=null):Promise<WorkBoard>{
 const result=await call(id,undefined,date);
 if(!('board' in result)||!result.board)throw Error('Missing work board');
 return result.board;
}
const command=(row:WorkRow,action:string,extra:Record<string,unknown>={})=>({key:row.key,version:row.version,action,...extra});
const mine=async(id:string)=> (await board(id)).rows.find(row=>row.views.includes('mine'))!;
let revision:number;
let ledger:{version:number;records:Record<string,Track>}|null;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(now));vi.resetAllMocks();
 ledger=null;revision=0;
 db.access.mockImplementation(async(user:StoredUser)=>access(user.userCode!));
 db.events.mockResolvedValue({items:[],issues:[]});
 db.sources.mockImplementation(async(items:WorkItem[])=>({items,issues:[]}));
 db.read.mockImplementation(async()=>ledger?{state:structuredClone(ledger),revision}:null);
 db.save.mockImplementation(async(_scope:string,state:typeof ledger,expected:number)=>{
  if(expected!==revision)return {ok:false};
  ledger=structuredClone(state);revision++;
  return {ok:true,document:{state:structuredClone(ledger),revision}};
 });
});
afterEach(()=>vi.useRealTimers());

describe('Handover board scope and redaction',()=>{
 it('keeps quiet reminders searchable without counting them, and keeps ownership, blockers and follow-ups current',()=>{
  const reminder:WorkItem={id:'old',source:'Requirement',title:'Bar pace',department:'Bar',ownerId:null,due:'2026-11-24',createdAt:'2026-11-24',href:'/operations/requirements/old',pastReminder:'Bar target · 2026-11-24'};
  const id=bookKey({...reminder,id:'follow'});
  const tracked:Track={key:id,day:null,requester:actor('manager').id,requesterName:'Staff manager',history:[]};
  const items=[reminder,reminder,{...reminder,id:'follow'},{...reminder,id:'block',blocked:'Check'},
   {...reminder,id:'owned',ownerId:'one'},{...reminder,id:'transfer',nextId:'manager'},
   {...reminder,id:'risk',priority:'CRITICAL' as const}];
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{[id]:tracked},{items,issues:[]},null,now);
  expect(board.rows.filter(r=>r.period==='Past reminders').map(r=>r.title)).toEqual(['Bar target · 2026-11-24']);
  expect(boardSummary(board,'house')).toMatchObject({current:5,incoming:1,pending:1});
  expect(board.rows.find(r=>r.key===id)?.views).toContain('following');
 });
 it('has a single row across assigned, team, following and duty relationships',()=>{
  const roster={...access('one'),team:[person('two')],onDuty:()=>true};
  const item=deskEvent({ownerId:'one',nextId:'two',requesterId:'one'});
  const {board}=projectBoard(roster,staff,actor('one'),{}, {items:[item,item],issues:[]},null,now);
  expect(board.rows).toHaveLength(1);
  const [row]=board.rows;
  expect(row.views.sort()).toEqual(['duty','following','mine','team']);
  expect(row).toMatchObject({reports:['two'],owner:'Staff one',next:'Staff two',overdue:true,age:120});
  expect(boardSummary(board,'personal')).toMatchObject({current:1,owned:1,pending:1,incoming:0,outgoing:1});
  expect(board.views).not.toContain('house');
 });
 it('keeps unrelated records out of personal scope and hides private fields on team work',()=>{
  const roster={...access('one'),team:[person('two')]};
  const item=deskEvent({ownerId:'two',source:'Guest Care',sensitive:true,title:'Guest complaint',sourceRef:'private-case-key',
   permission:'GUEST_CASE_VIEW',href:'/operations/guest-care?case=private-case-key',blocked:'private blocker'});
  const track:Track={key:bookKey(item),day:null,requester:'another',requesterName:'private requester',
   history:[{actor:'Private staff',by:'uid',label:'Internal update',note:'private note',at:now}]};
  const {board}=projectBoard(roster,staff,actor('one'),{[track.key]:track},{
   items:[item,deskEvent({id:'unrelated',title:'Private action',ownerId:'outsider'})],issues:[]},null,now);
  expect(board.rows).toMatchObject([{views:['team'],history:[],actions:[],requester:null,href:null,blocked:'Blocked at source'}]);
  expect(JSON.stringify(board)).not.toMatch(/private|guest complaint|unrelated/i);
 });
 it('does not turn a personal repair permission into department-wide repair visibility',()=>{
  const roster={...access('one'),onDuty:()=>true};
  const repair=deskEvent({id:'maintenance:one',source:'Maintenance',ownerId:'one',department:'Maintenance',
   permission:'MAINTENANCE_VIEW',href:'/tools/maintenance#repair-one'});
  const {board}=projectBoard(roster,profile('MAINTENANCE_VIEW'),actor('one'),{},{
   items:[repair,{...repair,id:'maintenance:two',title:'Other repair',ownerId:'two',href:'/tools/maintenance#repair-two'}],issues:[]},null,now);
  expect(board.rows).toMatchObject([{href:'/tools/maintenance#repair-one'}]);
  expect(JSON.stringify(board)).not.toContain('Other repair');
 });
 it('protects guest transfer links while preserving the named recipient’s ability to accept',()=>{
  const work=deskEvent({source:'Guest Care',title:'Guest case operational handoff',sensitive:true,
   ownerId:'one',nextId:'two',requirementId:'case-work',permission:'STAFF_OVERVIEW_VIEW',href:'/operations/staff-overview/handoff/case-work'});
  const project=(id:string,rights:AccessProfile)=>projectBoard(access(id),rights,actor(id),{}, {items:[work],issues:[]},null,now).board;
  const [incoming]=project('two',staff).rows;
  expect(incoming).toMatchObject({incoming:true,requirementId:'case-work',href:work.href,actions:[]});
  expect(project('outsider',staff).rows).toEqual([]);
  expect(project('manager',manager).rows[0].href).toBeNull();
 });
 it('shows the event date independently from the work deadline and routes unplanned checks only to the correct operating day',()=>{
  const tomorrow='2026-12-02';
  const items=[deskEvent({occurrenceDate:tomorrow}),deskEvent({id:'event:b:check:brief',occurrenceDate:day,href:null,briefingTeam:'Front Desk'}),
   deskEvent({id:'event:c:check:brief',due:tomorrow+'T13:00',occurrenceDate:tomorrow,href:null,briefingTeam:'Front Desk'})];
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{}, {items,issues:[]},null,now);
  expect(board.rows.find(r=>r.href==='/operations/events/a')).toMatchObject({period:'Current',occurrenceDate:tomorrow});
  expect(board.rows.find(r=>r.href?.startsWith('/app'))).toMatchObject({href:'/app#desk-programme-b-brief',briefingTeam:'Front Desk',occurrenceDate:day});
  expect(board.rows.find(r=>r.period==='Upcoming')).toMatchObject({href:null,occurrenceDate:tomorrow});
 });
 it('counts current records once and keeps future and earlier event work visible separately',()=>{
  const items=[deskEvent(),deskEvent({id:'future',due:'2026-12-03T10:00'}),deskEvent({id:'past',due:'2026-11-30T12:00'}),
   deskEvent({id:'date',source:'Bar',department:'Bar',due:day,permission:'BAR_VIEW',href:'/operations/bar'})];
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{}, {items,issues:['Confirm coverage.']},null,now);
  expect(board.rows).toHaveLength(4);
  expect(board.rows.filter(r=>r.period==='Current')).toHaveLength(2);
  expect(board.rows.find(r=>r.source==='Bar')).toMatchObject({due:day,overdue:false});
  expect(boardSummary(board,'house')).toMatchObject({current:2,readiness:'INCOMPLETE'});
  expect(boardSummary(board,'front-desk')).toMatchObject({current:1});
 });
});

describe('Handover authorization and persistence',()=>{
 it('rejects wrong-property, missing role, invalid date, and unbound personal requests before any writes',async()=>{
  await expect(call('one',undefined,null,{...staff,properties:['elsewhere']})).rejects.toMatchObject({code:403});
  await expect(call('one',undefined,null,{...staff,permissions:[]})).rejects.toMatchObject({code:403});
  await expect(call('one',create,day)).rejects.toMatchObject({code:403});
  await expect(call('manager',create,'2026-02-31')).rejects.toMatchObject({code:403});
  await expect(call('manager',create,'2026-12-02')).rejects.toMatchObject({code:403});
  db.access.mockResolvedValueOnce({...access('one'),personId:null});
  await expect(call('one')).rejects.toMatchObject({code:409});
  expect(db.save).not.toHaveBeenCalled();
 });
 it('requires explicit manager authority and eligible recipients even for direct submissions',async()=>{
  await expect(call('one',create,day,profile('HOUSE_MANAGER_DAILY'))).rejects.toMatchObject({code:403});
  await expect(call('manager',create)).rejects.toMatchObject({code:400});
  await expect(call('manager',{...create,recipient:'unlinked'},day)).rejects.toMatchObject({code:409});
  await expect(call('manager',{...create,recipient:'manager'},day)).rejects.toMatchObject({code:400});
  expect(db.save).not.toHaveBeenCalled();
 });
 it('persists one assignment on retry, rejects changed content and detects concurrent writes',async()=>{
  const first=await call('manager',create,day);
  expect(await call('manager',create,day)).toEqual(first);
  await expect(call('manager',{...create,title:'Changed'},day)).rejects.toMatchObject({code:409});
  await expect(call('manager',{...create,note:'Changed blocker'},day)).rejects.toMatchObject({code:409});
  await expect(call('manager',create,'2026-11-30')).rejects.toMatchObject({code:409});
  await expect(call('manager',{...create,operationId:'another-intent-02'},day)).rejects.toMatchObject({code:409});
  const row=await mine('one');
  expect(row).toMatchObject({owner:'Staff one',requester:'Staff manager',title:create.title,due:day+'T23:00:00.000Z'});
  expect((await board('manager',day)).rows[0].key).toBe(row.key);
  expect((await board('outsider')).rows).toEqual([]);
  expect(revision).toBe(1);
  db.save.mockResolvedValueOnce({ok:false});
  await expect(call('one',command(row,'note',{note:'Unsaved'}))).rejects.toMatchObject({code:409});
  expect((await mine('one')).history).toHaveLength(1);
 });
 it('retains the outgoing owner until acceptance, rejects stale versions, and limits acceptance to the active receiver',async()=>{
  await call('manager',create,day);
  const row=await mine('one');
  await call('one',command(row,'handoff',{recipient:'two',note:'Take over during the afternoon shift'}));
  const pending=await mine('two');
  expect(pending).toMatchObject({incoming:true,owner:'Staff one',next:'Staff two'});
  expect((await mine('one')).actions).toContain('withdraw');
  await expect(call('one',command(row,'note',{note:'Stale'}))).rejects.toMatchObject({code:409});
  await expect(call('manager',command(pending,'accept'))).rejects.toMatchObject({code:403});
  await expect(call('outsider',command(pending,'accept'))).rejects.toMatchObject({code:409});
  db.access.mockResolvedValueOnce({...access('two'),eligible:new Set(['one'])});
  await expect(call('two',command(pending,'accept'))).rejects.toMatchObject({code:403});
  await call('two',command(pending,'accept'));
  expect(await mine('two')).toMatchObject({owner:'Staff two',next:null,incoming:false});
  expect((await board('one')).rows).toHaveLength(0);
  expect(revision).toBe(3);
 });
 it('requires a recorded outcome and a separate authorized reviewer before closure',async()=>{
  await call('manager',create,day);
  const assigned=await mine('one');
  await expect(call('one',command(assigned,'submit'))).rejects.toMatchObject({code:400});
  await call('one',command(assigned,'submit',{note:'Checked both outlets'}));
  const submitted=await mine('one');
  expect(submitted.status).toBe('Awaiting verification');
  await expect(call('one',command(submitted,'verify'))).rejects.toMatchObject({code:403});
  await call('manager',command(submitted,'return',{note:'Please also check the spare cable'}));
  await call('one',command(await mine('one'),'submit',{note:'Checked the spare cable'}));
  await call('manager',command(await mine('one'),'verify'));
  const closed=await mine('one');
  expect(closed).toMatchObject({closed:true,period:'History',actions:[]});
  expect(closed.history.map(h=>h.label.split(' · ')[0])).toEqual(['Assigned','Result submitted','Returned for follow-up','Result submitted','Verified and closed']);
  expect(boardSummary(await board('one'),'personal').current).toBe(0);
 });
 it('distinguishes suggested event cover from assigned work, with review and verification in Event Command',async()=>{
  const work=deskEvent({suggestedId:'one',gap:'Confirm cover'});
  db.events.mockResolvedValue({items:[work],issues:[]});
  const [unassigned]=(await board('manager')).rows;
  expect(unassigned).toMatchObject({owner:'Unassigned',suggestion:'one',gap:'Confirm cover'});
  expect((await board('one')).rows).toEqual([]);
  await call('manager',command(unassigned,'assign',{recipient:'one'}));
  const owned=await mine('one');
  expect(owned).toMatchObject({owner:'Staff one',gap:null});
  await call('one',command(owned,'submit',{note:'Glasses in place'}));
  const [review]=(await board('manager')).rows;
  expect(review.status).toBe('Check in Event Command');
  expect(review.actions).not.toContain('verify');
  await expect(call('manager',command(review,'verify'))).rejects.toMatchObject({code:403});
  db.events.mockResolvedValue({items:[],issues:[]});
  expect((await board('one')).rows).toEqual([]);
  expect(revision).toBe(2);
 });
 it('fails visibly on missing saved receipts and broken ledger reads',async()=>{
  db.save.mockResolvedValueOnce({ok:true,document:{state:{records:{}}}});
  await expect(call('manager',create,day)).rejects.toMatchObject({code:503});
  db.read.mockResolvedValueOnce({revision:2,state:{version:1,records:{job:{key:'mismatch'}}}});
  await expect(call('manager',create,day)).rejects.toMatchObject({code:503});
  expect(db.save).toHaveBeenCalledTimes(1);
 });
 it('prevents unrelated writes or misleading saves if the source disappears',async()=>{
  db.events.mockResolvedValue({items:[deskEvent()],issues:[]});
  const [item]=(await board('manager',day)).rows;
  await call('manager',command(item,'link'),day);
  const [linked]=(await board('manager',day)).rows;
  expect(linked).toMatchObject({linked:true,linkedDay:day});
  db.events.mockRejectedValue(new Error('private upstream details'));
  const unavailable=await board('manager',day);
  expect(unavailable.rows).toEqual([]);
  expect(unavailable.issues).toContain('Event Command unavailable.');
  expect(JSON.stringify(unavailable)).not.toContain('private upstream details');
  await expect(call('manager',command(linked,'note',{note:'Cannot attach'}),day)).rejects.toMatchObject({code:409});
  expect(revision).toBe(1);
 });
});

describe('Source-specific workflow boundaries',()=>{
 it('keeps external verification at its source, even for managers',()=>{
  for(const source of ['Maintenance','Guest Care','Inspection','Training','Cleaning','Purchasing'] as const){
   const item=deskEvent({source,ownerId:'one'});
   for(const id of ['one','manager']){
    const actions=availableActions(item,undefined,actor(id),false);
    for(const action of ['assign','submit','verify','handoff'])expect(actions).not.toContain(action);
   }
  }
 });
 it('retains the owner on a declined or withdrawn transfer and requires an explanation for a decline',()=>{
  const first=newTask(create,actor('manager'),day,now);
  const item=ownTask(first);
  const offered=transition(item,first,first.key,actor('one'),{action:'handoff',recipient:'two',note:'Cover the last hour'},null,now,names);
  expect(()=>transition(item,offered,first.key,actor('two'),{action:'decline'},null,now,names)).toThrow();
  for(const [id,action] of [['one','withdraw'],['two','decline']]){
   const result=transition(item,offered,first.key,actor(id),{action,note:'No cover required'},null,now,names);
   expect(result.assigned).toBe('one');
   expect(result.offered).toBeUndefined();
  }
  expect(first.history).toHaveLength(1);
 });
 it('does not allow submission while a saved blocker still applies',()=>{
  const first=newTask({...create,note:'Waiting on parts'},actor('manager'),day,now);
  const item=ownTask(first);
  const actions=availableActions(item,first,actor('one'),false);
  expect(actions).toContain('resume');
  expect(actions).not.toContain('submit');
  expect(availableActions(item,{...first,review:true},actor('manager'),false)).not.toContain('verify');
  const next=transition(item,first,first.key,actor('one'),{action:'resume'},null,now,names);
  expect(availableActions(item,next,actor('one'),false)).toContain('submit');
 });
});

describe('Existing departmental work',()=>{
 it('keeps prep due today current and separates past and future Marketing by occurrence and due date',()=>{
  const base=deskEvent({source:'Marketing',permission:'TOOLS_MARKETING',href:'/tools/marketing?task=poster',ownerId:'one',department:'Marketing',
   briefingTeam:'Event Lead',outcome:'Publish the approved date',occurrenceDate:'2026-12-02'});
  const items=[base,{...base,id:'later',due:'2026-12-02'},{...base,id:'earlier',occurrenceDate:'2026-11-25',due:'2026-11-24'},
   {...base,id:'transfer',occurrenceDate:'2026-11-25',due:'2026-11-24',nextId:'two'}];
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{},{items,issues:[]},null,now);
  expect(board.rows.find(r=>r.key===bookKey(base))).toMatchObject({period:'Current',owner:'Staff one',outcome:base.outcome,briefingTeam:'Event Lead',occurrenceDate:'2026-12-02'});
  expect(board.rows.find(r=>r.key===bookKey(items[1]))?.period).toBe('Upcoming');
  expect(board.rows.find(r=>r.key===bookKey(items[2]))?.period).toBe('Past events');
  expect(boardSummary(board,'house').current).toBe(2);
  const denied=projectBoard(access('one'),staff,actor('one'),{},{items,issues:[]},null,now).board;
  expect(denied.rows.length).toBe(4);
  expect(denied.rows.every(r=>!r.href&&!r.outcome&&!r.briefingTeam)).toBe(true);
 });
 it('does not disclose protected outcomes or use the role as a named assignment',()=>{
  const source={items:[deskEvent({ownerRole:'Event Lead'}),deskEvent({id:'protected',sensitive:true,source:'Guest Care',outcome:'private text',ownerRole:'private role'})],issues:[]};
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{},source,null,now);
  expect(board.rows.find(r=>r.source==='Event')).toMatchObject({owner:'Unassigned',ownerRole:'Event Lead'});
  expect(JSON.stringify(board)).not.toContain('private');
 });
});

it('respects native shift ownership even if a linked requirement transfers or a colleague is on duty',()=>{
 const shift=deskEvent({source:'Shift',permission:'FRONT_DESK_VIEW',ownerId:'one',shiftOwnerId:'two',outcome:'Desk instructions',href:'/app#handover-shift-abc'});
 const source={items:[shift],issues:[]},rights=profile('FRONT_DESK_VIEW');
 const viewer={...access('one'),onDuty:()=>true};
 const read=(item:WorkItem)=>projectBoard(viewer,rights,actor('one'),{},{...source,items:[item]},null,now).board;
 expect(read(shift).rows[0]).toMatchObject({title:'Assigned shift work',href:null,views:['mine']});
 expect(JSON.stringify(read(shift))).not.toContain('Desk instructions');
 expect(read({...shift,ownerId:'two'}).rows).toHaveLength(0);
 expect(read({...shift,shiftOwnerId:'one'}).rows[0]).toMatchObject({href:shift.href,outcome:shift.outcome});
});

it('keeps overnight close in Current and schedules the following daytime check in Upcoming',()=>{
 const items=[deskEvent({id:'close',occurrenceDate:day,due:'2026-12-02T03:00'}),deskEvent({id:'feedback',occurrenceDate:day,due:'2026-12-02T13:00'})];
 const display=(time:string)=>projectBoard(access('manager'),manager,actor('manager'),{},{items,issues:[]},null,time).board;
 expect(display('2026-12-02T08:00:00Z').rows.map(r=>r.period)).toEqual(['Current','Upcoming']);
 expect(display('2026-12-02T13:00:00Z').rows.map(r=>r.period)).toEqual(['Past events','Current']);
});

describe('House Manager section follow-ups',()=>{
 it('attaches the day and section to the staff-safe assignment without passing along the private note',async()=>{
  const sectionId='gap-readiness',secret='Manager-only reason';
  const scope='house-manager-day:'+HANDOVER_PROPERTY+':'+day;
  const entry={scope,state:{[sectionId]:secret}};
  db.read.mockImplementation(async(id:string)=>id===scope?entry:ledger?{state:structuredClone(ledger),revision}:null);
  const request={...create,sectionId};
  await call('manager',request,day);
  await call('manager',request,day);
  expect(revision).toBe(1);
  expect(JSON.stringify(ledger)).not.toContain(secret);
  const task=await mine('one');
  expect(task).toMatchObject({title:create.title,linkedDay:day,managerSection:{id:sectionId,title:'Room Readiness & Maintenance'},blocked:null});
  expect(JSON.stringify(task)).not.toContain(secret);
  expect((await board('manager',day)).rows[0].managerSection).toEqual(task.managerSection);
  await expect(call('manager',{...request,sectionId:'gap-walkthrough'},day)).rejects.toMatchObject({code:409});
  await call('one',command(task,'submit',{note:'Ready now'}));
  const pending=(await board('manager',day)).rows[0];
  await call('manager',command(pending,'verify'),day);
  expect((await board('manager',day)).rows[0]).toMatchObject({period:'History',managerSection:task.managerSection});
 });
 it('rejects unknown sections, missing saved notes and reasons from other days',async()=>{
  await expect(call('manager',{...create,sectionId:'invented'},day)).rejects.toMatchObject({code:400});
  await expect(call('manager',{...create,sectionId:'gap-readiness'},day)).rejects.toMatchObject({code:409});
  db.read.mockImplementation(async(id:string)=>id.startsWith('house-manager-day:')?{scope:id+'other',state:{'gap-readiness':'X'}}:null);
  await expect(call('manager',{...create,sectionId:'gap-readiness'},day)).rejects.toMatchObject({code:503});
  expect(db.save).not.toHaveBeenCalled();
 });
});

describe('Schedule ownership and guest return scope',()=>{
 it('keeps the original shift owner through handoff, even over a schedule change, then honors acceptance',async()=>{
  const roster=(ownerId:string)=>db.events.mockResolvedValue({items:[deskEvent({ownerId,suggestedId:ownerId})],issues:[]});
  roster('one');
  const work=await mine('one');
  expect(work).toMatchObject({scheduledOwner:true,owner:'Staff one',suggestion:null});
  expect((await board('manager')).rows[0].views).toContain('team');
  await call('one',command(work,'handoff',{recipient:'two',note:'Taking over afternoon'}));
  roster('outsider');
  expect(await mine('one')).toMatchObject({owner:'Staff one',next:'Staff two',status:'Awaiting acceptance'});
  expect(await mine('outsider')).toBeUndefined();
  await call('two',command(await mine('two'),'accept'));
  expect(await mine('two')).toMatchObject({owner:'Staff two',gap:'Different from Schedule'});
  expect(await mine('one')).toBeUndefined();
 });
 it('keeps a submitted result waiting on the same performer and preserves an explicit assignment',async()=>{
  const work=deskEvent({ownerId:'one',suggestedId:'one'});
  db.events.mockResolvedValue({items:[work],issues:[]});
  await call('one',command(await mine('one'),'submit',{note:'Invitations sent'}));
  db.events.mockResolvedValue({items:[deskEvent({suggestedId:'two',ownerId:'two'})],issues:[]});
  expect(await mine('one')).toMatchObject({owner:'Staff one',status:'Check in Event Command'});
  expect(await mine('two')).toBeUndefined();
  expect((await board('manager')).rows[0].actions).not.toContain('verify');
 });
 it('keeps a return assignee and the governed case owner on one item with restricted details',async()=>{
  const guest:WorkItem={source:'Guest Care',department:'Front Desk',id:'guest:abc',title:'Follow up on a guest complaint',
   sensitive:true,ownerId:'two',leadId:'one',status:'Guest return · Check now',due:now,createdAt:now,href:'/operations/guest-care?case=abc&return=1',permission:'GUEST_CASE_VIEW'};
  db.events.mockResolvedValue({items:[guest],issues:[]});
  const visible=await call('one',undefined,null,profile('GUEST_CASE_VIEW','FRONT_DESK_VIEW'));
  expect(visible.board?.rows).toMatchObject([{views:['mine'],owner:'Staff two',returnOwner:'Staff one',status:'Guest return · Check now'}]);
  expect((await board('manager')).rows).toMatchObject([{reports:['one'],returnOwner:'Staff one'}]);
  const denied=await mine('two');
  expect(denied).toMatchObject({status:'Open',href:null});
  expect(denied.returnOwner).toBeUndefined();
 });
});

describe('Handover by operating day',()=>{
 it('moves a future House Manager task to Upcoming in all views and brings decisions back to Current',async()=>{
  await call('manager',{...create,due:'2026-12-02T13:15'},day);
  const task=await mine('one');
  expect(task.period).toBe('Upcoming');
  const lead=await board('manager');
  expect(lead.rows.filter(r=>r.key===task.key)).toHaveLength(1);
  expect(lead.rows[0].period).toBe('Upcoming');
  expect(lead.rows[0].views).toEqual(expect.arrayContaining(['team','following','house']));
  expect(boardSummary(lead,'house').current).toBe(0);
  await call('one',command(task,'handoff',{recipient:'two',note:'Check in the morning.'}));
  const incoming=await mine('two');
  expect(incoming).toMatchObject({period:'Current',group:'Handoffs',incoming:true});
  await call('two',command(incoming,'accept'));
  expect((await mine('two')).period).toBe('Upcoming');
  await call('two',command(await mine('two'),'submit',{note:'Checked with the supervisor.'}));
  expect(await mine('two')).toMatchObject({period:'Current',group:'Waiting for verification'});
  await call('manager',command((await board('manager')).rows[0],'verify'));
  expect(await mine('two')).toMatchObject({period:'History',closed:true});
 });
 it('separates overdue, undated and future work without delaying critical or blocked items',()=>{
  const make=(id:string,due:string|null,extra:Partial<WorkItem>={})=>deskEvent({source:'Maintenance',id,due,title:id,...extra});
  const items=[make('late',day+'T12:15'),make('unknown',null),make('today',day),
   make('night','2026-12-02T12:59:00Z'),make('tomorrow','2026-12-02T13:00:00Z'),
   make('urgent','2026-12-02',{priority:'CRITICAL'}),make('blocked','2026-12-02',{blocked:'Check supplies'}),
   make('review','2026-12-02',{status:'Needs verification'})];
  const {board}=projectBoard(access('manager'),manager,actor('manager'),{}, {items,issues:[]},null,now);
  expect(Object.fromEntries(board.rows.map(r=>[r.title,r.group??r.period]))).toEqual({
   late:'Overdue',unknown:'No deadline',today:'Today',night:'Today',tomorrow:'Upcoming',
   urgent:'Urgent',blocked:'Blocked',review:'Waiting for verification'
  });
  expect(boardSummary(board,'house').current).toBe(7);
 });
});
