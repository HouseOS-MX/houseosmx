import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterAll,afterEach,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import fixture from './fixtures/s1-schedule.sanitized.json';
import type {ToolsState} from '@/domain/tools';
import type {StoredUser} from '@/server/house-store';
const session=vi.hoisted(()=>({token:'',interleave:null as null|(()=>Promise<void>)}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/house-store',async()=>{const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');return {...actual,saveSharedDocument:async(...args:Parameters<typeof actual.saveSharedDocument>)=>{if(args[0]==='tools'&&session.interleave){const action=session.interleave;session.interleave=null;await action();}return actual.saveSharedDocument(...args)}}});
import {PUT} from '@/app/api/shared/[scope]/route';
import {createSession,createUser,getSharedDocument,listAllUsers,storageMode} from '@/server/house-store';
import {POST as createPerson} from '@/app/api/people/route';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {scheduleEditedState,weekStartForDate} from '@/domain/schedule-roster';
import {PATCH,GET as scheduleContext} from '@/app/api/schedule/route';
import {GET} from '@/app/api/shared/[scope]/route';
import {scheduleChanges} from '@/domain/schedule-write';
import {clearWeekPreview,cleanScheduleWeek,scheduleWeekSnapshot} from '@/domain/schedule-week-reset';
import {assignResponsibility,ensureOperatingWeek} from '@/domain/schedule-responsibilities';
import {scheduleActivitiesForDate,activityScheduleAssignment} from '@/domain/schedule-activities';
import {preserveHumanAttribution} from '@/server/human-attribution-writer';
import {saveResponsibilityDefinition} from '@/domain/schedule-responsibility-definitions';
let editor:StoredUser,second:StoredUser,viewer:StoredUser,initial:ToolsState;
const property='8335835769864192',week='2026-10-26';
const scopedPermissions=['SCHEDULE_PROPERTY_VIEW','SHIFT_CREATE','SHIFT_EDIT','SHIFT_ASSIGN','SHIFT_DELETE'] as const;
const read=async()=>{const d=await getSharedDocument('tools');return {...d!,state:d!.state as ToolsState}};
const signIn=async(u:StoredUser)=>{session.token=(await createSession(u.id)).token};
const replace=async(s:ToolsState)=>{const d=await read();expect(seed('tools',s,d.revision,'Synthetic fixture').ok).toBe(true)};
const send=async(body:unknown)=>PATCH(new Request('https://isolated.invalid/api/schedule',{method:'PATCH',body:JSON.stringify(body)}));
const edit=async(next:ToolsState,before?:ToolsState)=>send({mode:'EDIT',changes:scheduleChanges(before??(await read()).state,next)});
const remove=(state:ToolsState,id='s1-future-shift')=>scheduleEditedState(state,state.scheduleAssignments.filter(r=>r.id!==id),new Set([week]));
const assertUnrelated=(before:ToolsState,after:ToolsState,selected=week)=>{for(const [key,value] of Object.entries(before))if(!key.startsWith('schedule'))expect(JSON.stringify(after[key as keyof ToolsState])).toBe(JSON.stringify(value));expect(after.scheduleAssignments.filter(r=>weekStartForDate(r.date)!==selected)).toEqual(before.scheduleAssignments.filter(r=>weekStartForDate(r.date)!==selected));};
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',process.env.HOUSEOS_S1_E2E_DB||path.join(mkdtempSync(path.join(tmpdir(),'houseos-s1-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');expect(storageMode()).toBe('sqlite');
 editor=await createUser('Synthetic Schedule Manager','General Manager','8642','21');
 second=await createUser('Synthetic Second Manager','General Manager','9753','23');viewer=await createUser('Synthetic Schedule Viewer','Volunteer','1357','22');
 initial=structuredClone(fixture) as unknown as ToolsState;
 initial.people.push(...[editor,second,viewer].map((u,i)=>({id:`s1-operator-${i}`,name:u.displayName,authUserId:u.id,userCode:u.userCode,active:true,primaryFunction:'Management' as const,functions:['Management' as const,'Front Desk' as const,'Activities' as const],phone:''})),{id:'s1-retired-person',name:'Synthetic former Person',active:true,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''});
 const futureId=initial.scheduleAssignments.find(r=>r.date==='2026-10-27'&&r.position==='FD Staff AM')!.id,inactiveId=initial.scheduleAssignments.find(r=>r.date==='2026-10-30'&&r.position==='FD Staff AM')!.id;
 initial=assignResponsibility(initial,week,'FD-STAFF-AM','2026-10-27','s1-operator-0',()=> 'unused',futureId);
 initial=assignResponsibility(initial,week,'FD-STAFF-AM','2026-10-30','s1-retired-person',()=> 'unused',inactiveId);initial.scheduleAssignments=initial.scheduleAssignments.map(r=>r.id===futureId?{...r,id:'s1-future-shift'}:r.id===inactiveId?{...r,id:'s1-inactive-shift'}:r);initial.people.find(p=>p.id==='s1-retired-person')!.active=false;
 expect(seed('tools',initial,0,'Synthetic fixture').ok).toBe(true);
 await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Synthetic fixture');await setUserAccessAssignment(second.id,{permissions:[...scopedPermissions],properties:[property]},'Synthetic fixture');await setUserAccessAssignment(viewer.id,{permissions:['SCHEDULE_PROPERTY_VIEW'],properties:[property]},'Synthetic fixture');
});
// Oct 19 is the current fixture week and Oct 26 is the editable future week.
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});
 vi.setSystemTime(new Date('2026-10-19T18:00:00Z'));
});
afterEach(()=>{vi.useRealTimers();});
beforeEach(async()=>{const d=await read();seed('tools',initial,d.revision,'Synthetic fixture');session.interleave=null;await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Synthetic fixture');await signIn(editor)});
it('C-SUP-02A creates scheduling-only Front Desk people and persists assignments for both managers',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-21T18:00:00Z'));
 try{
  await recoveredOctoberWeek();const users=await listAllUsers(),ids:string[]=[];
  for(const name of ['Synthetic New Front Desk One','Synthetic New Front Desk Two']){
   const response=await createPerson(new Request('https://isolated.invalid/api/people',{method:'POST',body:JSON.stringify({action:'CREATE',person:{name,active:true,primaryFunction:'Front Desk',functions:['Front Desk'],staffType:'STAFF'}})}));
   expect(response.status).toBe(200);const result=await response.json();expect(result.person.authUserId).toBeUndefined();expect(result.person.userCode).toBeUndefined();ids.push(result.person.id);
  }
  expect(await listAllUsers()).toEqual(users);
  const before=(await read()).state;let next=assignResponsibility(before,'2026-10-19','FD-STAFF-AM','2026-10-22',ids[0],()=> 'csup02-new-fd-one');next=assignResponsibility(next,'2026-10-19','FD-STAFF-PM','2026-10-22',ids[1],()=> 'csup02-new-fd-two');
  expect((await edit(next,before)).status).toBe(200);
  for(const actor of [editor,second]){await signIn(actor);const response=await GET(new Request('https://isolated.invalid/'),{params:Promise.resolve({scope:'tools'})});expect(response.status).toBe(200);const saved=(await response.json()).state;expect(saved.scheduleAssignments.filter((row:any)=>row.id.startsWith('csup02-new-fd-')).map((row:any)=>row.personId)).toEqual(ids);}
 }finally{vi.useRealTimers();}
});
it('C-SUP-02A persists configured Bar variants and optional volunteer coverage without rewriting history',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-21T18:00:00Z'));
 try{
  await recoveredOctoberWeek();let state=(await read()).state;
  const definitions=[['AFTERNOON','Bar afternoon','13:00','18:00'],['NIGHT','Bar night','17:00','00:00'],['VOL-1','Bar volunteer','19:00','00:00'],['VOL-2','Bar volunteer 2','19:00','00:00']];
  for(const [id,name,start,end] of definitions){const next=saveResponsibilityDefinition(state,{department:'Bar',name,start,end,weekdays:[4],effectiveFrom:'2026-10-22',oneDay:true,active:true},()=>`RSP-CSUP02-${id}`);expect((await edit(next,state)).status).toBe(200);state=(await read()).state;}
  const people=definitions.map(([id])=>({id:`csup02-${id}`,name:`Synthetic ${id}`,active:true,primaryFunction:'Bar' as const,functions:['Bar' as const],phone:'',staffType:id.startsWith('VOL')?'VOLUNTEER' as const:'STAFF' as const}));
  await replace({...state,people:[...state.people,...people]});const before=(await read()).state;
  let next=before;for(const [id] of definitions)next=assignResponsibility(next,'2026-10-19',`RSP-CSUP02-${id}`,'2026-10-22',`csup02-${id}`,()=>`csup02-shift-${id}`);
  expect((await edit(next,before)).status).toBe(200);const after=(await read()).state;
  expect(after.scheduleAssignments.filter(row=>row.id.startsWith('csup02-shift-')&&row.start==='19:00')).toHaveLength(2);
  expect(after.scheduleAssignments.find(row=>row.id==='csup02-shift-NIGHT')?.endDate).toBe('2026-10-23');
  expect(after.scheduleAssignments.filter(row=>row.id.startsWith('csup-monday')||row.id==='csup-archived')).toEqual(before.scheduleAssignments.filter(row=>row.id.startsWith('csup-monday')||row.id==='csup-archived'));
  for(const actor of [editor,second]){await signIn(actor);const response=await GET(new Request('https://isolated.invalid/'),{params:Promise.resolve({scope:'tools'})});expect(response.status).toBe(200);expect((await response.json()).state.scheduleAssignments.filter((row:any)=>row.id.startsWith('csup02-shift-'))).toHaveLength(4);}
 }finally{vi.useRealTimers();}
});
afterAll(async()=>{if(process.env.HOUSEOS_S1_E2E_DB){const browser=structuredClone(initial);const event=browser.calendarEvents.find(e=>e.date==='2026-10-28')!;browser.calendarEvents.push({...event,id:'s1-second-calendar-activity',title:'Synthetic Music Circle',start:'16:00',end:'17:00'});await replace(browser);
 // Initialize the existing canonical policy projection before taking browser integrity fingerprints.
 await replace((await read()).state);await setUserAccessAssignment(editor.id,{permissions:'ALL',properties:[property]},'Synthetic fixture');await setUserAccessAssignment(second.id,{permissions:[...scopedPermissions],properties:[property]},'Synthetic fixture');}});
async function recoveredOctoberWeek(){
 const original=(await read()).state,selected='2026-10-19';
 const row={function:'Front Desk' as const,position:'Recorded staffing',person:editor.displayName,personId:'s1-operator-0',start:'07:00',end:'14:00',location:'Apapacho',status:'PUBLISHED' as const};
 const state=ensureOperatingWeek({...original,scheduleStatus:'DRAFT',people:[...original.people,{id:'csup-former-fd',name:'Synthetic historical FD',active:false,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''},{id:'csup-former-bar',name:'Synthetic historical Bar',active:false,primaryFunction:'Bar',functions:['Bar'],phone:''}],scheduleAssignments:[...original.scheduleAssignments.filter(r=>weekStartForDate(r.date)!==selected),{...row,id:'csup-monday',date:'2026-10-19',start:'14:00',end:'21:00'},{...row,id:'csup-monday-fd',date:'2026-10-19',person:'Synthetic historical FD',personId:'csup-former-fd',start:'16:00',end:'21:00'},{...row,id:'csup-monday-bar',date:'2026-10-19',person:'Synthetic historical Bar',personId:'csup-former-bar',function:'Bar',start:'18:00',end:'23:00'},{...row,id:'csup-archived',date:'2026-10-23',status:'ARCHIVED'}],schedulePublications:{...original.schedulePublications,[selected]:{weekStart:selected,status:'DRAFT'}}},selected);
 await replace(state);return (await read()).state;
}
it.each(['2026-10-20','2026-10-21'])('C-SUP-01 saves %s after a partial-week clear without changing protected rows',async date=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));
 try{const before=await recoveredOctoberWeek(),next=assignResponsibility(before,'2026-10-19','FD-STAFF-AM',date,'s1-operator-0',()=>`csup-${date}`);
 const response=await edit(next,before);console.log(JSON.stringify({case:'C-SUP-01 current/future save',date,status:response.status,body:await response.clone().json()}));expect(response.status).toBe(200);
 const after=(await read()).state;expect(after.scheduleAssignments.filter(r=>r.id.startsWith('csup-monday')||r.id==='csup-archived')).toEqual(before.scheduleAssignments.filter(r=>r.id.startsWith('csup-monday')||r.id==='csup-archived'));
 for(const actor of [editor,second]){await signIn(actor);const fresh=await GET(new Request('https://isolated.invalid/'),{params:Promise.resolve({scope:'tools'})});expect(fresh.status).toBe(200);expect((await fresh.json()).state.scheduleAssignments.find((r:any)=>r.id===`csup-${date}`)).toMatchObject({date,personId:'s1-operator-0',status:'DRAFT'});}
 for(const [key,value] of Object.entries(before))if(!key.startsWith('schedule'))expect(after[key as keyof ToolsState]).toEqual(value);
 }finally{vi.useRealTimers();}
});
it.each(['csup-monday','csup-archived'])('C-SUP-01 denies moving or reviving protected assignment %s',async id=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));
 try{const before=await recoveredOctoberWeek(),next={...before,scheduleAssignments:before.scheduleAssignments.map(r=>r.id===id?{...r,date:'2026-10-22',status:'DRAFT' as const}:r)};
 const response=await edit(next,before);expect(response.status).toBe(403);expect((await read()).state).toEqual(before);
 }finally{vi.useRealTimers();}
});
it('C-SUP-01 previews and clears only eligible partial-week staffing, retaining historical and archived rows',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));
 try{const before=await recoveredOctoberWeek(),withCurrent=assignResponsibility(before,'2026-10-19','FD-STAFF-AM','2026-10-20','s1-operator-0',()=> 'csup-current');await replace(withCurrent);
 const expected=(await read()).state,preview=clearWeekPreview(expected,'2026-10-19');expect(preview.eligibleDates).toEqual(['2026-10-20','2026-10-21','2026-10-22','2026-10-23','2026-10-24','2026-10-25']);expect(preview.removableRows.map(r=>r.id)).toEqual(['csup-current']);expect(preview.protectedRows).toHaveLength(4);
 const response=await send({mode:'CLEAR',week:'2026-10-19',expectedWeek:scheduleWeekSnapshot(expected,'2026-10-19')});expect(response.status).toBe(200);
 const after=(await read()).state;expect(after.scheduleAssignments).toEqual(expected.scheduleAssignments.filter(r=>r.id!=='csup-current'));expect(after.scheduleTemplateWeeks).toEqual(expected.scheduleTemplateWeeks);assertUnrelated(expected,after,'2026-10-19');
 }finally{vi.useRealTimers();}
});
it('C-SUP-01 expires the clear confirmation when the property date advances',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));
 try{const before=await recoveredOctoberWeek(),expectedWeek=scheduleWeekSnapshot(before,'2026-10-19');vi.setSystemTime(new Date('2026-10-21T18:00:00Z'));
 expect((await send({mode:'CLEAR',week:'2026-10-19',expectedWeek})).status).toBe(409);expect((await read()).state).toEqual(before);
 }finally{vi.useRealTimers();}
});
it('saves whole-Tools removal without reclassifying unchanged attributed exclusions',async()=>{
 const before=await read(),row=before.state.scheduleAssignments.find(r=>r.date==='2026-10-20')!;
 expect(row).toBeDefined();const next=scheduleEditedState(before.state,before.state.scheduleAssignments.filter(r=>r.id!==row.id),new Set([weekStartForDate(row.date)]));
 const response=await PUT(new Request('https://isolated.invalid/',{method:'PUT',body:JSON.stringify({state:next,expectedRevision:before.revision})}),{params:Promise.resolve({scope:'tools'})});
 const body=await response.json();console.log(JSON.stringify({case:'S1 baseline removal',status:response.status,error:body.error}));
 expect(response.status).toBe(200);expect(body.error).toBeUndefined();const after=(await read()).state;expect(after.scheduleAssignments).toEqual(before.state.scheduleAssignments.filter(assignment=>assignment.id!==row.id));for(const [key,value] of Object.entries(before.state))if(!key.startsWith('schedule'))expect(JSON.stringify(after[key as keyof ToolsState])).toBe(JSON.stringify(value));
});
it('preserves canonical JSON order for an unchanged excluded action during a Schedule write',async()=>{const state=(await read()).state,after=preserveHumanAttribution(state,remove(state)) as ToolsState,plan=state.eventPlans[0],action=plan.departmentWork!.find(r=>r.executionRequired===false&&r.humanAttribution)!,other=after.eventPlans[0].departmentWork!.find(r=>r.id===action.id)!;expect(other).toEqual(action);expect(JSON.stringify(other)).toBe(JSON.stringify(action));});
it.each(['s1-future-shift','s1-inactive-shift'])('removes %s and preserves all unrelated records, People and history',async id=>{const before=(await read()).state,response=await edit(remove(before,id));expect(response.status).toBe(200);expect((await response.json()).ok).toBe(true);const after=(await read()).state;expect(after.scheduleAssignments.some(r=>r.id===id)).toBe(false);assertUnrelated(before,after);await signIn(second);const fresh=await GET(new Request('https://isolated.invalid/'),{params:Promise.resolve({scope:'tools'})});expect(fresh.status).toBe(200);expect((await fresh.json()).state.scheduleAssignments.some((r:any)=>r.id===id)).toBe(false);});
it('replaces an eligible Person while retaining shift ID, dates and times',async()=>{const before=(await read()).state,row=before.scheduleAssignments.find(r=>r.id==='s1-future-shift')!,next=assignResponsibility(before,week,'FD-STAFF-AM',row.date,'s1-operator-1',()=> 'unused',row.id);expect((await edit(next)).status).toBe(200);const after=(await read()).state,r=after.scheduleAssignments.find(r=>r.id===row.id)!;expect(r).toMatchObject({id:row.id,date:row.date,start:row.start,end:row.end,personId:'s1-operator-1',person:second.displayName});assertUnrelated(before,after);await signIn(second);expect((await read()).state.scheduleAssignments.find(r=>r.id===row.id)?.personId).toBe('s1-operator-1')});
it('allows a second manager with narrow Schedule grants to remove without Event grants',async()=>{await signIn(second);const before=(await read()).state;expect((await edit(remove(before))).status).toBe(200);assertUnrelated(before,(await read()).state)});
it('denies unauthorized and expired sessions without mutation',async()=>{const before=await read();await signIn(viewer);expect((await edit(remove(before.state))).status).toBe(403);expect(await read()).toEqual(before);session.token='';expect((await edit(remove(before.state))).status).toBe(401);expect(await read()).toEqual(before)});
it.each(['SHIFT_ASSIGN','SHIFT_EDIT','SHIFT_CREATE','SHIFT_DELETE'] as const)('does not expand missing %s authority',async permission=>{const before=await read();await setUserAccessAssignment(editor.id,{permissions:scopedPermissions.filter(p=>p!==permission),properties:[property]},'Synthetic fixture');let next=remove(before.state);if(permission==='SHIFT_ASSIGN')next=assignResponsibility(before.state,week,'FD-STAFF-AM','2026-10-27','s1-operator-1',()=> 'unused','s1-future-shift');if(permission==='SHIFT_EDIT')next={...before.state,scheduleAssignments:before.state.scheduleAssignments.map(r=>r.id==='s1-future-shift'?{...r,notes:'Changed'}:r)};if(permission==='SHIFT_CREATE')next={...before.state,scheduleAssignments:[...before.state.scheduleAssignments,{id:'s1-new-shift',date:'2026-11-02',function:'Front Desk',position:'Extra shift',person:editor.displayName,personId:'s1-operator-0',start:'07:00',end:'14:00',location:'Apapacho',status:'DRAFT'}]};expect((await edit(next)).status).toBe(403);expect(await read()).toEqual(before)});
it('rejects inactive replacements, overlaps and forged Person names',async()=>{const before=await read(),row=before.state.scheduleAssignments.find(r=>r.id==='s1-future-shift')!;for(const patch of [{personId:'s1-retired-person',person:'Synthetic former Person'},{person:'Forged Person'},{date:'2026-10-30',personId:'s1-retired-person',person:'Synthetic former Person'}]){const next={...before.state,scheduleAssignments:before.state.scheduleAssignments.map(r=>r.id===row.id?{...r,...patch}:r)};expect((await edit(next)).ok).toBe(false);expect(await read()).toEqual(before)}});
it('rejects historical and another department mutations',async()=>{const before=await read(),past=before.state.scheduleAssignments.find(r=>r.date<'2026-10-12')!;expect((await edit({...before.state,scheduleAssignments:before.state.scheduleAssignments.filter(r=>r.id!==past.id)})).status).toBe(403);expect(await read()).toEqual(before);await setUserAccessAssignment(editor.id,{permissions:['SCHEDULE_DEPARTMENT_VIEW','SHIFT_DELETE','SHIFT_EDIT'],properties:[property]},'Synthetic fixture');const actor=before.state.people.find(p=>p.id==='s1-operator-0')!;actor.functions=['Management'];actor.primaryFunction='Management';await replace(before.state);const current=(await read()).state;expect((await edit(remove(current))).status).toBe(403)});
it('protects same-record conflicts while merging an independent Event save',async()=>{const before=(await read()).state,draft=remove(before);const current=structuredClone(before);current.eventPlans[0].departmentWork![0].observation='Synthetic concurrent observation';await replace(current);expect((await edit(draft,before)).status).toBe(200);expect((await read()).state.eventPlans).toEqual(current.eventPlans);const base=(await read()).state,next=remove(base,'s1-inactive-shift');const concurrent=structuredClone(base);concurrent.scheduleAssignments.find(r=>r.id==='s1-inactive-shift')!.notes='Newer shift';await replace(concurrent);expect((await edit(next,base)).status).toBe(409);expect((await read()).state).toEqual(concurrent)});
it('retries a document CAS while preserving concurrent D1 observations',async()=>{const before=(await read()).state;session.interleave=async()=>{const current=(await read()).state;current.eventPlans[0].departmentWork![0].observation='CAS preserved';await replace(current)};expect((await edit(remove(before))).status).toBe(200);expect((await read()).state.eventPlans[0].departmentWork![0].observation).toBe('CAS preserved')});
it('rechecks grants on CAS retry',async()=>{const before=(await read()).state;session.interleave=async()=>{await setUserAccessAssignment(editor.id,{permissions:['SCHEDULE_PROPERTY_VIEW'],properties:[property]},'Synthetic fixture');await replace((await read()).state)};expect((await edit(remove(before))).status).toBe(403);expect((await read()).state.scheduleAssignments).toEqual(before.scheduleAssignments)});
it('shows exact draft clear impact; cancellation requires no write; confirmation clears only selected week',async()=>{const before=await read(),preview=clearWeekPreview(before.state,week);expect(preview).toMatchObject({property:'Apapacho',from:week,to:'2026-11-01',assignments:37,departments:['Front Desk','Bar','Activities'],denial:null});expect(preview.coverageGaps.length).toBeGreaterThan(0);expect(await read()).toEqual(before);const response=await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before.state,week)});expect(response.status).toBe(200);const after=(await read()).state;expect(after.scheduleAssignments.filter(r=>weekStartForDate(r.date)===week)).toHaveLength(0);assertUnrelated(before.state,after);expect(after.scheduleTemplateWeeks).toEqual(before.state.scheduleTemplateWeeks)});
it.each(['2026-10-05','2026-10-12'])('denies historical clear for %s',async selected=>{vi.setSystemTime(new Date('2026-10-19T18:00:00Z'));try{await signIn(editor);const before=await read();expect((await send({mode:'CLEAR',week:selected,expectedWeek:scheduleWeekSnapshot(before.state,selected)})).status).toBe(400);expect(await read()).toEqual(before);}finally{vi.useRealTimers()}});
it('rejects a stale clear confirmation',async()=>{const before=(await read()).state,current=structuredClone(before);current.scheduleAssignments.find(r=>r.id==='s1-future-shift')!.notes='New manager update';await replace(current);expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(409);expect((await read()).state).toEqual(current)});
it('starts a clean new week from applicable definitions with no copied people',async()=>{const before=(await read()).state,selected='2026-11-02';expect((await send({mode:'NEW',week:selected,expectedWeek:scheduleWeekSnapshot(before,selected)})).status).toBe(200);const after=(await read()).state;expect(after.scheduleAssignments).toEqual(before.scheduleAssignments);expect(after.scheduleTemplateWeeks!.find(w=>w.weekStart===selected)?.slots.length).toBeGreaterThan(0);expect(after.schedulePublications?.[selected].status).toBe('DRAFT');expect((await send({mode:'NEW',week,expectedWeek:scheduleWeekSnapshot(after,week)})).ok).toBe(false)});
it('rejects malicious unrelated fields and oversized commands truthfully without mutation',async()=>{const before=await read();expect((await send({mode:'EDIT',changes:[{key:'eventPlans',id:'any',before:null,next:{}}]})).status).toBe(400);const response=await send({mode:'EDIT',changes:[],padding:'x'.repeat(260_000)});expect(response.status).toBe(413);expect((await response.json()).error).toContain('nothing was saved');expect(await read()).toEqual(before)});
it('keeps the Schedule request and response small even with a large unrelated Tools record',async()=>{const state=(await read()).state;state.exportHistory=[{id:'Synthetic-large-export',format:'CSV',scope:'Synthetic',generatedAt:'2026-10-14',generatedBy:'Synthetic',rows:1,payload:'x'.repeat(5_000_000)}] as any;await replace(state);const changes=scheduleChanges(state,remove(state));expect(Buffer.byteLength(JSON.stringify({mode:'EDIT',changes}))).toBeLessThan(10_000);const response=await send({mode:'EDIT',changes});expect(response.status).toBe(200);expect(Buffer.byteLength(await response.text())).toBeLessThan(1000);expect((await read()).state.exportHistory).toEqual(state.exportHistory)});
it('lists only dated Activities, preserves multiple items and retains saved times',async()=>{const state=(await read()).state;expect(scheduleActivitiesForDate(state,'2026-10-28').map(i=>i.event?.title)).toContain('Karaoke');const karaoke=scheduleActivitiesForDate(state,'2026-10-28').find(i=>i.event?.title==='Karaoke')!;expect(karaoke.event?.start).toBe('18:00');expect(karaoke.assignments[0].start).toBe('19:00');state.calendarEvents.push({...karaoke.event!,id:'Synthetic-second-activity',title:'Second dated Activity'});expect(scheduleActivitiesForDate(state,'2026-10-28')).toHaveLength(2);expect(scheduleActivitiesForDate(state,'2026-11-01')).toHaveLength(0);expect(scheduleActivitiesForDate(state,'2026-10-29').some(i=>!i.event&&i.assignments[0].position==='Beer Pong')).toBe(true)});
it('saves a dated Activities assignment without changing its Event or lead',async()=>{const before=(await read()).state,event=before.calendarEvents.find(e=>e.date==='2026-10-26')!,row={...activityScheduleAssignment(event,'s1-operator-0',before),id:'s1-dated-activity'};const next=scheduleEditedState(before,[...before.scheduleAssignments,row],new Set([week]));expect((await edit(next)).status).toBe(200);const after=(await read()).state;expect(after.scheduleAssignments.find(r=>r.id===row.id)).toMatchObject({activityId:event.id,start:event.start,end:event.end,personId:'s1-operator-0'});assertUnrelated(before,after)});
it('provides only dated Schedule Activity context to a second Schedule manager',async()=>{await signIn(second);const response=await scheduleContext(new Request(`https://isolated.invalid/api/schedule?week=${week}`));expect(response.status).toBe(200);const body=await response.json();expect(body.events.some((e:any)=>e.title==='Karaoke')).toBe(true);expect(body.events.every((e:any)=>!('eventLeadPersonId' in e)&&!('performance' in e)&&!('activityStandardId' in e))).toBe(true);session.token='';expect((await scheduleContext(new Request(`https://isolated.invalid/api/schedule?week=${week}`))).status).toBe(401)});
it('denies client-forged attribution even for a view-only operator',async()=>{const before=await read();await signIn(viewer);const next={...before.state,scheduleAssignments:before.state.scheduleAssignments.map(row=>row.id==='s1-future-shift'?{...row,humanAttribution:{updated:{actorUserId:'forged',actorName:'Forged'}}}:row)} as ToolsState;expect((await edit(next)).status).toBe(400);expect(await read()).toEqual(before)});
it('prevents bulk clear through the ordinary edit command even with all grants',async()=>{const before=await read();const next={...before.state,scheduleAssignments:before.state.scheduleAssignments.filter(row=>!['s1-future-shift','s1-inactive-shift'].includes(row.id))};expect((await edit(next)).status).toBe(400);expect(await read()).toEqual(before)});
it('repairs the reported Oct 20 single removal with existing ALL authority while preserving published governance',async()=>{const before=(await read()).state,row=before.scheduleAssignments.find(r=>r.date==='2026-10-20')!,next=scheduleEditedState(before,before.scheduleAssignments.filter(r=>r.id!==row.id),new Set(['2026-10-19']));expect((await edit(next)).status).toBe(200);const after=(await read()).state;expect(after.schedulePublications?.['2026-10-19']).toEqual(before.schedulePublications?.['2026-10-19']);expect(after.scheduleAssignments).toEqual(before.scheduleAssignments.filter(r=>r.id!==row.id));for(const [key,value] of Object.entries(before))if(!key.startsWith('schedule'))expect(JSON.stringify(after[key as keyof ToolsState])).toBe(JSON.stringify(value));});

async function publishedResetFixture(){
 const state=(await read()).state;
 state.scheduleAssignments=state.scheduleAssignments.map(row=>weekStartForDate(row.date)===week?{...row,status:'PUBLISHED'}:row);
 state.schedulePublications={...state.schedulePublications,[week]:{weekStart:week,status:'PUBLISHED',publishedBy:'Synthetic prior publisher',publishedAt:'2026-10-01T18:00:00Z'}};
 state.scheduleTemplateWeeks=state.scheduleTemplateWeeks?.map(row=>row.weekStart===week?{...row,published:true}:row);
 await replace(state);return (await read()).state;
}
it('resets a published future week with existing property-manager grants and persists after fresh reads',async()=>{
 const before=await publishedResetFixture();await signIn(second);
 const preview=clearWeekPreview(before,week);
 expect(preview.denial).toBeNull();expect(preview.assignments).toBe(before.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week).length);
 const response=await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)});
 console.log(JSON.stringify({case:'Published future-week reset',status:response.status,body:await response.clone().json()}));expect(response.status).toBe(200);
 expect((await response.json()).ok).toBe(true);const after=await read();
 expect(after.state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week)).toHaveLength(0);
 expect(after.state.schedulePublications?.[week].status).toBe('DRAFT');expect(after.updatedBy).toBe(second.displayName);
 expect(after.state.scheduleTemplateWeeks).toEqual(before.scheduleTemplateWeeks);expect(after.state.scheduleTemplates).toEqual(before.scheduleTemplates);assertUnrelated(before,after.state);
 for(const user of [second,editor]){await signIn(user);const fresh=await GET(new Request('https://isolated.invalid/'),{params:Promise.resolve({scope:'tools'})});expect(fresh.status).toBe(200);const canonical=(await fresh.json()).state;expect(canonical.scheduleAssignments.filter((row:any)=>weekStartForDate(row.date)===week)).toHaveLength(0);expect(canonical.schedulePublications[week].status).toBe('DRAFT');}
 const audit=(await getSharedDocument('audit-ledger'))?.state as {entries:{action:string;target:string;actorUserId?:string}[]};expect(audit.entries[0]).toMatchObject({action:'UPDATE_SCHEDULE',target:week,actorUserId:second.id});
});
it('clears only today and later staffing in the current published week, preserving past and archived assignments',async()=>{
 const before=await publishedResetFixture();const archived=before.scheduleAssignments.find(row=>row.date==='2026-10-31')!;archived.status='ARCHIVED';await replace(before);
 vi.setSystemTime(new Date('2026-10-28T18:00:00Z'));
 try{await signIn(editor);const protectedRows=before.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week&&(row.date<'2026-10-28'||row.status==='ARCHIVED'));
 const preview=clearWeekPreview(before,week);expect(preview.denial).toBeNull();expect(preview.assignments).toBe(before.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week&&!protectedRows.some(prior=>prior.id===row.id)).length);
 expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(200);
 const after=(await read()).state;expect(after.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week)).toEqual(protectedRows);expect(after.schedulePublications?.[week].status).toBe('DRAFT');assertUnrelated(before,after);expect(after.scheduleTemplateWeeks).toEqual(before.scheduleTemplateWeeks);
 }finally{vi.useRealTimers()}
});
it('keeps New Schedule and generic unpublish authority unchanged for a published week',async()=>{
 const before=await publishedResetFixture();await signIn(second);
 expect((await send({mode:'NEW',week,expectedWeek:scheduleWeekSnapshot(before,week)})).ok).toBe(false);
 const next={...before,schedulePublications:{...before.schedulePublications,[week]:{weekStart:week,status:'DRAFT'}}};
 const generic=await PUT(new Request('https://isolated.invalid/',{method:'PUT',body:JSON.stringify({state:{schedulePublications:next.schedulePublications},expectedRevision:(await read()).revision})}),{params:Promise.resolve({scope:'tools'})});
 expect(generic.status).toBe(403);expect((await generic.json()).error).toContain('SCHEDULE_UNPUBLISH');expect((await read()).state).toEqual(before);
});
it('retains explicit confirmation, property/delete authority and stale-preview protection for published reset',async()=>{
 const before=await publishedResetFixture();expect((await send({mode:'CLEAR',week})).status).toBe(400);
 await signIn(viewer);expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(403);
 await setUserAccessAssignment(second.id,{permissions:scopedPermissions.filter(p=>p!=='SHIFT_DELETE'),properties:[property]},'Synthetic fixture');await signIn(second);expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(403);
 await signIn(editor);const current=structuredClone(before);current.scheduleAssignments.find(row=>weekStartForDate(row.date)===week)!.notes='Newer manager edit';await replace(current);
 expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(409);expect((await read()).state).toEqual(current);
});
it('rechecks the published reset snapshot on CAS retry and preserves concurrent D1 work',async()=>{
 const before=await publishedResetFixture();session.interleave=async()=>{const current=(await read()).state;current.eventPlans[0].departmentWork![0].observation='Preserved during published reset';await replace(current)};
 expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(200);expect((await read()).state.eventPlans[0].departmentWork![0].observation).toBe('Preserved during published reset');
});
it('leaves canonical House tasks, archives and payments untouched by the published reset',async()=>{
 const before=await publishedResetFixture(),houseBefore={tasks:[{id:'synthetic-operational-task',title:'Keep this task',status:'OPEN'}],developmentTaskArchive:[{id:'synthetic-archived-task',title:'Keep archive'}],cashRequests:[{id:'synthetic-payment',amount:123,status:'PAYMENT_PENDING'}]};
 const existing=await getSharedDocument('house');expect(seed('house',houseBefore,existing?.revision??0,'Synthetic fixture').ok).toBe(true);const storedHouse=await getSharedDocument('house');
 expect((await send({mode:'CLEAR',week,expectedWeek:scheduleWeekSnapshot(before,week)})).status).toBe(200);
 expect(await getSharedDocument('house')).toEqual(storedHouse);
});
