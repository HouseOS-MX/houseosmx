import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile,Permission} from '@/config/access/permissions';
import type {MaintenanceStatus} from '@/domain/tools';

const fixture=vi.hoisted(()=>({
 profile:null as AccessProfile|null,
 actor:{id:'verifier',displayName:'Independent Verifier',userCode:'02',role:'Owner',active:true},
 document:{scope:'tools',revision:1,state:{} as Record<string,unknown>,updatedAt:'2026-10-01T00:00:00Z',updatedBy:'worker'},
 save:vi.fn(),
}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({
 readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async()=>structuredClone(fixture.document))(),fields),sessionUser:async()=>fixture.actor,
 getSharedDocument:async()=>structuredClone(fixture.document),
 listAllUsers:async()=>[],
 saveSharedDocument:async(_scope:string,state:Record<string,unknown>,revision:number)=>{
  fixture.save(state,revision);
  fixture.document={...fixture.document,state:structuredClone(state),revision:revision+1};
  return{ok:true,document:structuredClone(fixture.document)};
 },
}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>fixture.profile,permissionDenied:()=>Response.json({error:'Denied'},{status:403})}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:async()=>{},changedTopLevelKeys:(before:Record<string,unknown>,after:Record<string,unknown>)=>Object.keys(after).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]))}));
import {GET,PUT} from '@/app/api/shared/[scope]/route';

import {POST as ownerClose} from '@/app/api/maintenance/[id]/owner-close/route';
const closeRequest=()=>ownerClose(new Request('https://synthetic.invalid/api/maintenance/maintenance/owner-close',{
 method:'POST',body:JSON.stringify({status:'ASSIGNED',stepsRevision:0}),
}),{params:Promise.resolve({id:'maintenance'})});

const ticket={id:'maintenance',status:'SUBMITTED' as MaintenanceStatus,assignedPersonId:'worker',assignedPersonName:'Worker',requiredOutcome:'Functional repair',assignmentDue:'Today',evidence:['Recorded functional test'],verification:'Independent functional verification',sourceWorkId:'work'};
const allow=(permissions:Permission[])=>fixture.profile={id:'fixture',label:'Fixture',mode:'USER',properties:['8335835769864192'],permissions:['TOOLS',...permissions]};
const stored=(status:MaintenanceStatus,patch:Record<string,unknown>={})=>fixture.document.state.maintenanceTickets=[{...ticket,status,...patch}];
const transition=(status:MaintenanceStatus,patch:Record<string,unknown>={})=>{
 const prior=(fixture.document.state.maintenanceTickets as typeof ticket[])[0];
 return PUT(new Request('https://synthetic.invalid/api/shared/tools',{method:'PUT',body:JSON.stringify({expectedRevision:fixture.document.revision,state:{...fixture.document.state,maintenanceTickets:[{...prior,status,...patch}]}})}),{params:Promise.resolve({scope:'tools'})});
};
beforeEach(()=>{fixture.save.mockClear();allow([]);fixture.document.revision=1;fixture.document.state={people:[{id:'worker',name:'Worker',userCode:'01',active:true},{id:'verifier',name:'Independent Verifier',userCode:'02',authUserId:fixture.actor.id,active:true}],maintenanceTickets:[{...ticket}]};});

describe('canonical maintenance lifecycle authority',()=>{
 it('saves a decision on an existing issue only with update permission and retains its source',async()=>{
  stored('OPEN',{verification:undefined});
  expect((await transition('OPEN',{repairRoute:'ESCALATE'})).status).toBe(403);
  allow(['MAINTENANCE_UPDATE']);
  expect((await transition('OPEN',{repairRoute:'ESCALATE'})).status).toBe(200);
  expect(fixture.document.state.maintenanceTickets).toMatchObject([{sourceWorkId:'work',repairRoute:'ESCALATE'}]);
  expect((await transition('OPEN',{repairRoute:null})).status).toBe(403);
  expect((await transition('OPEN',{repairRoute:'OTHER'})).status).toBe(403);
 });
 it('does not reclassify archived or verified tickets',async()=>{
  allow(['MAINTENANCE_UPDATE']);
  stored('OPEN',{ownerClosure:{at:'2026-12-07T18:00:00Z',userId:'owner',name:'Owner'}});
  expect((await transition('OPEN',{repairRoute:'IN_HOUSE'})).status).toBe(403);
  stored('VERIFIED');
  expect((await transition('VERIFIED',{repairRoute:'ESCALATE'})).status).toBe(403);
 });
 it('archives an assigned ticket exactly once without advancing repair or inspection',async()=>{
  stored('ASSIGNED',{verification:undefined,defectImpact:'BLOCKING'});allow(['MAINTENANCE_VERIFY']);
  const before=structuredClone(fixture.document.state.maintenanceTickets);
  expect((await closeRequest()).status).toBe(200);
  const [{ownerClosure,...after}]=fixture.document.state.maintenanceTickets as Array<Record<string,unknown>>;
  expect([after]).toEqual(before);expect(ownerClosure).toMatchObject({userId:fixture.actor.id,name:fixture.actor.displayName});
  expect((await closeRequest()).status).toBe(200);expect(fixture.save).toHaveBeenCalledOnce();
 });
 it('requires an Owner even when a manager has verification access',async()=>{
  stored('ASSIGNED');allow(['MAINTENANCE_VERIFY']);fixture.actor.role='General Manager';
  try{expect((await closeRequest()).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();}finally{fixture.actor.role='Owner';}
 });
 it('preserves the closure receipt when an independent verifier later verifies a submitted repair',async()=>{
  const ownerClosure={at:'2026-12-07T18:00:00Z',userId:'owner',name:'Owner'};
  stored('SUBMITTED',{verification:undefined,ownerClosure});allow(['MAINTENANCE_VERIFY']);
  const response=await transition('VERIFIED',{verification:'Physically rechecked repair'});
  expect(response.status).toBe(200);expect((await response.json()).state.maintenanceTickets[0].ownerClosure).toEqual(ownerClosure);
 });
 it('denies a submitted owner closure receipt through a regular ticket edit',async()=>{
  stored('ASSIGNED');allow(['MAINTENANCE_UPDATE','MAINTENANCE_VERIFY']);
  expect((await transition('ASSIGNED',{ownerClosure:{at:'2026-12-07',userId:'owner',name:'Owner'}})).status).toBe(403);
  expect(fixture.save).not.toHaveBeenCalled();
 });
 it('allows OPEN to DIAGNOSING under update authority',async()=>{stored('OPEN',{verification:undefined});allow(['MAINTENANCE_UPDATE']);expect((await transition('DIAGNOSING')).status).toBe(200);});
 it('requires assignment authority when assigning named work',async()=>{stored('DIAGNOSING',{verification:undefined,assignedPersonId:undefined,assignedPersonName:undefined});allow(['MAINTENANCE_UPDATE']);expect((await transition('ASSIGNED',{assignedPersonId:'worker',assignedPersonName:'Worker'})).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();allow(['MAINTENANCE_ASSIGN','MAINTENANCE_UPDATE']);expect((await transition('ASSIGNED',{assignedPersonId:'worker',assignedPersonName:'Worker'})).status).toBe(200);});
 it('requires completion authority for ASSIGNED to SUBMITTED',async()=>{stored('ASSIGNED',{verification:undefined});allow(['MAINTENANCE_UPDATE']);expect((await transition('SUBMITTED')).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();allow(['MAINTENANCE_COMPLETE']);expect((await transition('SUBMITTED')).status).toBe(200);});
 it('allows independent SUBMITTED to VERIFIED under verification authority',async()=>{stored('SUBMITTED',{verification:undefined});allow(['MAINTENANCE_VERIFY']);expect((await transition('VERIFIED',{verification:'Observed repair works'})).status).toBe(200);});
 it.each(['VERIFIED','CLOSED'] as const)('requires verification authority for %s',async status=>{stored(status==='VERIFIED'?'SUBMITTED':'VERIFIED');allow(['MAINTENANCE_REOPEN','MAINTENANCE_UPDATE','MAINTENANCE_COMPLETE']);expect((await transition(status)).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it.each(['VERIFIED','CLOSED'] as const)('requires stored evidence and result for %s',async status=>{allow(['MAINTENANCE_VERIFY']);stored(status==='VERIFIED'?'SUBMITTED':'VERIFIED',{evidence:[]});expect((await transition(status)).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();stored(status==='VERIFIED'?'SUBMITTED':'VERIFIED');expect((await transition(status,{verification:''})).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it('does not accept evidence fabricated in the same verification request',async()=>{stored('SUBMITTED',{verification:undefined,evidence:[]});allow(['MAINTENANCE_VERIFY','MAINTENANCE_EVIDENCE_ADD']);expect((await transition('VERIFIED',{evidence:['New evidence'],verification:'Works'})).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it.each(['VERIFIED','CLOSED'] as const)('preserves independent verification for %s',async status=>{stored(status==='VERIFIED'?'SUBMITTED':'VERIFIED',{assignedPersonId:'verifier',assignedPersonName:fixture.actor.displayName});allow(['MAINTENANCE_VERIFY']);expect((await transition(status)).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it('closes VERIFIED work using verification authority without reopen authority and survives canonical GET refresh',async()=>{
  stored('VERIFIED');allow(['MAINTENANCE_VERIFY']);
  const saved=await transition('CLOSED');expect(saved.status).toBe(200);expect((await saved.json()).state.maintenanceTickets[0]).toEqual({...ticket,status:'CLOSED'});
  const refreshed=await GET(new Request('https://synthetic.invalid/api/shared/tools'),{params:Promise.resolve({scope:'tools'})});expect(refreshed.status).toBe(200);expect((await refreshed.json()).state.maintenanceTickets[0].status).toBe('CLOSED');expect(fixture.save).toHaveBeenCalledTimes(1);
 });
 it.each(['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'] as const)('cannot skip %s directly to CLOSED',async status=>{stored(status);allow(['MAINTENANCE_VERIFY','MAINTENANCE_REOPEN','MAINTENANCE_UPDATE','MAINTENANCE_COMPLETE']);expect((await transition('CLOSED')).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it.each(['VERIFIED','CLOSED'] as const)('cannot rewrite protected evidence from %s',async status=>{stored(status);allow(['MAINTENANCE_VERIFY','MAINTENANCE_REOPEN','MAINTENANCE_EVIDENCE_ADD']);expect((await transition(status==='VERIFIED'?'CLOSED':'DIAGNOSING',{evidence:['Rewritten']})).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
 it.each((['VERIFIED','CLOSED'] as const).flatMap(prior=>(['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'] as const).map(next=>({prior,next}))))('requires reopen authority for $prior to $next even with complete/update authority',async({prior,next})=>{stored(prior);allow(['MAINTENANCE_COMPLETE','MAINTENANCE_UPDATE']);const response=await transition(next);expect(response.status).toBe(403);expect((await response.json()).error).toContain('MAINTENANCE_REOPEN');expect(fixture.save).not.toHaveBeenCalled();});
 it.each((['VERIFIED','CLOSED'] as const).flatMap(prior=>(['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'] as const).map(next=>({prior,next}))))('allows an authorized reopen for $prior to $next',async({prior,next})=>{stored(prior);allow(['MAINTENANCE_REOPEN']);expect((await transition(next)).status).toBe(200);expect(fixture.save).toHaveBeenCalledOnce();});
 it('denies an unrelated profile both closure and reopen',async()=>{stored('VERIFIED');allow([]);expect((await transition('CLOSED')).status).toBe(403);expect((await transition('DIAGNOSING')).status).toBe(403);expect(fixture.save).not.toHaveBeenCalled();});
});
