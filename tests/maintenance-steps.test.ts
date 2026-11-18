import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile,Permission} from '@/config/access/permissions';
import type {MaintenanceTicket,RosterPerson,ToolsState} from '@/domain/tools';
import {maintenanceCanSubmit} from '@/domain/maintenance-assignment';
import {parseMaintenanceStepCommand,type MaintenanceStepCommand} from '@/domain/maintenance-steps';
import {personRemovalMode} from '@/domain/person-removal';
import {prepareScopedToolsWrite,projectToolsState} from '@/server/scoped-tools-access';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';

const mocks=vi.hoisted(()=>({doc:{revision:7,state:{} as ToolsState,scope:'tools',updatedAt:'2026-11-17T18:00:00Z',updatedBy:'Original'},user:{id:'manager-auth',displayName:'Synthetic Manager',userCode:'99'},profile:null as AccessProfile|null,denied:null as Response|null,save:vi.fn(),audit:vi.fn(),read:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:vi.fn(async()=>mocks.denied?{response:mocks.denied}:{user:mocks.user,profile:mocks.profile})}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>{mocks.read();return structuredClone(mocks.doc);},saveSharedDocument:async(...args:unknown[])=>mocks.save(...args)}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:async(...args:unknown[])=>mocks.audit(...args)}));
import {saveMaintenanceStep,transitionMaintenanceStep} from '@/server/maintenance-steps';

const profile=(permissions:Permission[]):AccessProfile=>({id:'synthetic',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions});
const manager=profile(['MAINTENANCE_VIEW','MAINTENANCE_ASSIGN','MAINTENANCE_REOPEN']);
const worker=profile(['MAINTENANCE_VIEW','MAINTENANCE_ACCEPT','MAINTENANCE_UPDATE','MAINTENANCE_COMPLETE']);
const people=[{id:'buyer',name:'Synthetic Buyer',active:true,authUserId:'buyer-auth'},{id:'repairer',name:'Synthetic Repairer',active:true,authUserId:'repairer-auth'},{id:'other',name:'Synthetic Other',active:true,authUserId:'other-auth'}] as RosterPerson[];
const ticket:MaintenanceTicket={id:'synthetic-ticket',title:'Synthetic bathroom repair',area:'Synthetic bathroom',problemClass:'Other',owner:'Maintenance',status:'ASSIGNED',severity:'NORMAL',reportedAt:'2026-11-01T00:00:00Z',due:'Recorded commitment',detail:'Original private context',assignedPersonId:'repairer',assignedPersonName:'Synthetic Repairer',requiredOutcome:'Functional repair',assignmentDue:'Recorded commitment',evidence:['Original photo reference'],sourceRequirementId:'existing-bathroom-report',sourceWorkId:'existing-work',defectImpact:'BLOCKING'};
let serial=0;
const command=(type:MaintenanceStepCommand['type'],patch:Partial<MaintenanceStepCommand>={}):MaintenanceStepCommand=>({operationId:'synthetic-operation-'+(++serial),expectedRevision:mocks.doc.state.maintenanceTickets[0].workSteps?.revision??0,type,...patch});
const current=()=>mocks.doc.state.maintenanceTickets[0];
const request=async(c:MaintenanceStepCommand)=>{const r=await saveMaintenanceStep(ticket.id,c);return{status:r.status,body:await r.json()};};
const actor=(id:'buyer'|'repairer'|'other')=>{mocks.user={id:id+'-auth',displayName:'Synthetic '+id,userCode:'99'};mocks.profile=worker;};
const add=async(action:string,personId:string)=>{const r=await request(command('ADD',{action,personId}));expect(r.status).toBe(200);return current().workSteps!.steps.at(-1)!.id;};
beforeEach(()=>{
 serial=0;mocks.denied=null;mocks.profile=manager;mocks.user={id:'manager-auth',displayName:'Synthetic Manager',userCode:'99'};mocks.read.mockClear();mocks.save.mockReset();mocks.audit.mockReset();mocks.audit.mockResolvedValue({});
 mocks.doc={revision:7,scope:'tools',state:{people:structuredClone(people),maintenanceTickets:[structuredClone(ticket),{...ticket,id:'unrelated-ticket',detail:'Unrelated private evidence'}],calendarEvents:[],scheduleAssignments:[],trainingProgress:[],marketingItems:[],exportHistory:[],standingResponsibilityLinks:[{preserve:'exact'}]} as unknown as ToolsState,updatedAt:'2026-11-17T18:00:00Z',updatedBy:'Original'};
 mocks.save.mockImplementation(async(_scope,state,revision,updatedBy,preserve)=>{if(revision!==mocks.doc.revision)return{ok:false,current:structuredClone(mocks.doc)};mocks.doc={...mocks.doc,state:preserve?preserve(mocks.doc.state,state,state):structuredClone(state),revision:revision+1,updatedBy,updatedAt:'2026-11-17T18:05:00Z'};return{ok:true,document:structuredClone(mocks.doc)};});
});

describe('ordered ticket work without changing repair or spending truth',()=>{
 it('persists separate owners, completes in order and hands over across authorized readers without changing original facts',async()=>{
  const original=JSON.stringify(mocks.doc.state),buyer=await add('Obtain approved replacement','buyer'),repairer=await add('Install replacement','repairer');
  actor('repairer');expect((await request(command('COMPLETE',{stepId:repairer,note:'Attempted too early'}))).status).toBe(409);
  actor('buyer');const start=await request(command('START',{stepId:buyer}));expect(start.status).toBe(200);expect(start.body.state.maintenanceTickets).toHaveLength(1);expect(JSON.stringify(start.body.state)).not.toContain('Unrelated private evidence');
  expect((await request(command('COMPLETE',{stepId:buyer,note:'Approved replacement obtained'}))).status).toBe(200);expect(current().workSteps?.steps[1].status).toBe('PENDING');expect(maintenanceCanSubmit(current())).toBe(false);
  actor('repairer');expect((await request(command('COMPLETE',{stepId:repairer,note:'Installation work completed for review'}))).status).toBe(200);
  expect(current().status).toBe('ASSIGNED');expect(current().verification).toBeUndefined();expect(maintenanceCanSubmit(current())).toBe(true);
  const {workSteps,...after}=current();expect(after).toEqual(ticket);expect(workSteps?.history).toHaveLength(5);expect(workSteps?.history.at(-1)).toMatchObject({actorUserId:'repairer-auth',actorPersonId:'repairer',actorName:'Synthetic repairer',type:'COMPLETE'});
  const withoutSteps={...mocks.doc.state,maintenanceTickets:mocks.doc.state.maintenanceTickets.map(({workSteps,...t})=>t)};expect(JSON.stringify(withoutSteps)).toBe(original);
  const refreshed=projectToolsState(structuredClone(mocks.doc.state),worker,mocks.user) as ToolsState;expect(refreshed.maintenanceTickets[0].workSteps).toEqual(workSteps);expect(mocks.audit).toHaveBeenCalledTimes(5);
 });
 it('allows a ticket-local step owner to find assigned work but never grants an unrelated worker access',async()=>{
  await add('Obtain approved replacement','buyer');actor('buyer');expect((projectToolsState(mocks.doc.state,worker,mocks.user) as ToolsState).maintenanceTickets.map(t=>t.id)).toEqual([ticket.id]);
  const visible=projectToolsState(mocks.doc.state,worker,mocks.user) as ToolsState;
  expect(prepareScopedToolsWrite(mocks.doc.state,{...visible,maintenanceTickets:visible.maintenanceTickets.map(t=>({...t,status:'SUBMITTED'}))},worker,mocks.user).denial).toContain('another Person');
  actor('other');expect((await request(command('COMPLETE',{stepId:current().workSteps!.steps[0].id,note:'Not my work'}))).status).toBe(404);
 });
 it('cannot grant a new role or perform financial/verification actions through a step command',async()=>{
  const id=await add('Obtain approved replacement','buyer');actor('buyer');mocks.profile=profile(['MAINTENANCE_VIEW']);expect((await request(command('COMPLETE',{stepId:id,note:'No authority'}))).status).toBe(403);
  expect(()=>parseMaintenanceStepCommand({...command('COMPLETE',{stepId:id}),type:'VERIFIED',paymentApproved:true})).toThrow();expect(current()).toMatchObject({status:'ASSIGNED',evidence:['Original photo reference'],defectImpact:'BLOCKING'});
 });
 it('requires current canonical active Person identity and rejects name-based or inactive assignment',async()=>{
  expect((await request(command('ADD',{action:'Buy part',personId:'Synthetic Buyer'}))).status).toBe(400);mocks.doc.state.people[0].active=false;expect((await request(command('ADD',{action:'Buy part',personId:'buyer'}))).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('records blocking, reassignment and dependency-safe reopening without removing prior receipts',async()=>{
  const a=await add('Buy approved part','buyer'),b=await add('Install approved part','repairer');actor('buyer');await request(command('BLOCK',{stepId:a,note:'Waiting for approved part'}));
  mocks.profile=manager;const edited=await request(command('EDIT',{stepId:a,action:'Collect approved part',personId:'other',note:'Owner handover'}));expect(edited.status).toBe(200);expect(current().workSteps!.steps[0]).toMatchObject({personId:'other',status:'PENDING'});
  actor('other');await request(command('COMPLETE',{stepId:a,note:'Part collected'}));actor('repairer');await request(command('COMPLETE',{stepId:b,note:'Installed'}));mocks.profile=manager;
  expect((await request(command('REOPEN',{stepId:a,note:'Needs correction'}))).status).toBe(409);expect((await request(command('REOPEN',{stepId:b,note:'Installation needs another check'}))).status).toBe(200);expect((await request(command('REOPEN',{stepId:a,note:'Part specification changed'}))).status).toBe(200);
  expect(current().workSteps!.history.map(r=>r.type)).toEqual(['ADD','ADD','BLOCK','EDIT','COMPLETE','COMPLETE','REOPEN','REOPEN']);expect(current().workSteps!.history[4].actorPersonId).toBe('other');expect(current().workSteps!.history[0].after.personId).toBe('buyer');
 });
 it.each(['SUBMITTED','VERIFIED','CLOSED'] as const)('locks steps in %s and preserves the ticket/history',async status=>{const a=await add('Buy part','buyer');current().status=status;const before=JSON.stringify(current());expect((await request(command('EDIT',{stepId:a,action:'Rewrite',personId:'other',note:'reason'}))).status).toBe(409);expect(JSON.stringify(current())).toBe(before);});
 it('requires explicit reopen authority and keeps later work dependent',async()=>{const a=await add('Buy part','buyer');actor('buyer');await request(command('COMPLETE',{stepId:a,note:'Part obtained'}));expect((await request(command('REOPEN',{stepId:a,note:'Try again'}))).status).toBe(403);});
});

describe('bounded persistence, safe retry and protected canonical history',()=>{
 it('recovers the exact action after an uncertain committed response without duplicate steps or receipts',async()=>{
  const normal=mocks.save.getMockImplementation()!;mocks.save.mockImplementationOnce(async(...args)=>{await normal(...args);throw Error('Response lost after commit');});
  const c=command('ADD',{action:'Buy approved part','personId':'buyer'});await expect(request(c)).rejects.toThrow('Response lost');const recovered=await request(c);expect(recovered.status).toBe(200);expect(recovered.body.recovered).toBe(true);expect(current().workSteps!.steps).toHaveLength(1);expect(current().workSteps!.history).toHaveLength(1);expect(mocks.save).toHaveBeenCalledTimes(1);
 });
 it('does not partially change the canonical ticket when persistence fails before commit',async()=>{const before=JSON.stringify(mocks.doc);mocks.save.mockRejectedValueOnce(Error('Storage unavailable'));await expect(request(command('ADD',{action:'Buy approved part',personId:'buyer'}))).rejects.toThrow();expect(JSON.stringify(mocks.doc)).toBe(before);expect(mocks.audit).not.toHaveBeenCalled();});
 it('rejects a stale editor after reassignment or another step change and does not overwrite either',async()=>{const c=command('ADD',{action:'Old draft',personId:'buyer'});await add('Current saved action','repairer');expect((await request(c)).status).toBe(409);expect(current().workSteps!.steps.map(s=>s.action)).toEqual(['Current saved action']);});
 it('merges an unrelated concurrent Tools change but rejects a concurrent step change on CAS retry',async()=>{
  const normal=mocks.save.getMockImplementation()!;mocks.save.mockImplementationOnce(async()=>{mocks.doc.state.maintenanceTickets[1].detail='Concurrent unrelated evidence';mocks.doc.revision++;return{ok:false,current:mocks.doc};});await add('Buy part','buyer');expect(mocks.doc.state.maintenanceTickets[1].detail).toBe('Concurrent unrelated evidence');
  mocks.save.mockImplementationOnce(async()=>{const next=transitionMaintenanceStep(current(),people,manager,mocks.user,command('ADD',{action:'Concurrent step',personId:'repairer'}),'2026-11-17T19:00:00Z');mocks.doc.state.maintenanceTickets[0]=next.ticket;mocks.doc.revision++;return{ok:false,current:mocks.doc};});const result=await request(command('ADD',{action:'Stale command',personId:'buyer'}));expect(result.status).toBe(409);mocks.save.mockImplementation(normal);expect(current().workSteps!.steps.map(s=>s.action)).toEqual(['Buy part','Concurrent step']);
 });
 it('keeps a durable actor-attributed receipt and warns accurately when central audit recording fails',async()=>{mocks.audit.mockRejectedValue(Error('Audit unavailable'));const r=await request(command('ADD',{action:'Buy part',personId:'buyer'}));expect(r.status).toBe(200);expect(r.body.auditWarning).toContain('Step saved');expect(current().workSteps!.history[0].actorUserId).toBe('manager-auth');});
 it('never reaches canonical sources on denied authentication/property access',async()=>{mocks.denied=Response.json({error:'Property denied'},{status:403});expect((await request(command('ADD',{action:'Buy part',personId:'buyer'}))).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('rejects operation ID reuse with altered content or another actor',async()=>{const c=command('ADD',{action:'Buy part',personId:'buyer'});await request(c);expect((await request({...c,action:'Rewrite original'})).status).toBe(409);mocks.user={id:'second-manager',displayName:'Other manager',userCode:'98'};expect((await request(c)).status).toBe(409);});
 it('rejects generic step forgery and incomplete-ticket submission; keeps original repair verify separation',async()=>{
  const before=structuredClone(mocks.doc.state);await add('Buy approved part','buyer');const after=structuredClone(mocks.doc.state);expect(sharedToolsDenial(before,after,profile(['MAINTENANCE_UPDATE','MAINTENANCE_ASSIGN']),mocks.user)).toContain('step');
  const next={...after,maintenanceTickets:after.maintenanceTickets.map(t=>t.id===ticket.id?{...t,status:'SUBMITTED'}:t)};expect(sharedToolsDenial(after,next,profile(['MAINTENANCE_COMPLETE']),mocks.user)).toContain('Complete every repair step');
 });
 it('prevents a step contributor verifying their own work even after role switching, while allowing an independent verifier',async()=>{const id=await add('Obtain approved part','buyer');actor('buyer');await request(command('COMPLETE',{stepId:id,note:'Part obtained'}));const before=structuredClone(mocks.doc.state);before.maintenanceTickets[0].status='SUBMITTED';const after=structuredClone(before);after.maintenanceTickets[0]={...after.maintenanceTickets[0],status:'VERIFIED',verification:'Observed repair works'};expect(sharedToolsDenial(before,after,profile(['MAINTENANCE_VERIFY']),mocks.user)).toContain('did not perform');actor('other');expect(sharedToolsDenial(before,after,profile(['MAINTENANCE_VERIFY']),mocks.user)).toBeNull();});
 it('protects Person history even after a step was reassigned',async()=>{const id=await add('Buy part','buyer');await request(command('EDIT',{stepId:id,action:'Buy part',personId:'repairer',note:'Handover'}));mocks.doc.state.people[0].authUserId=undefined;expect(personRemovalMode(mocks.doc.state,'buyer')).toBe('DEACTIVATE');});
});
