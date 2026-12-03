import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {operatingDateFor} from '@/domain/operating-day';
import {applyCaseTransition} from '@/domain/guest-case-lifecycle';
import type {GuestCase,RuntimeState} from '@/domain/types';
import {actOnGuestConductCase} from '@/server/guest-case-service';
import {getSharedDocument,readHouseForVerbalWarning,saveSharedDocument} from '@/server/house-store';
import {captureAuthenticatedActor,withHumanAttribution} from '@/server/human-attribution-context';
import {appendOperationalEventOnce,listOperationalEvents} from '@/server/binding-store';

const reconcile=vi.hoisted(()=>vi.fn(async(_id:string)=>{}));
const stock=vi.hoisted(()=>({queue:vi.fn(),today:vi.fn()}));
vi.mock('@/server/requirement-engine',()=>({reconcileVerbalWarningRequirements:reconcile}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:stock.queue}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:stock.today}));
vi.mock('@/server/person-model',()=>({canonicalPersonForUser:async()=>({id:'person-synthetic'})}));

const user={id:'synthetic-operator',userCode:'23',displayName:'Synthetic Reception',role:'Reception',active:true,createdAt:'2026-09-07T12:00:00Z'};
const original:GuestCase={id:'first',time:user.createdAt,guest:'Synthetic',reservationID:'synthetic-stay',category:'Guest Conduct & Safety',severity:'low',detail:'Synthetic conduct case',immediateAction:'Review the incident',guestOwner:'Front Desk',opsOwner:'Front Desk',status:'OPEN',
 conduct:{propertyId:'8335835769864192',reservationID:'synthetic-stay',offense:'NOISE_AFTER_QUIET_HOURS',offenseLabel:'Noise',qualifiers:{},policyLevel:1,classificationState:'POLICY_ASSIGNED',description:'Original observation',reportingActor:{id:user.id,displayName:user.displayName},occurredAt:user.createdAt,createdAt:user.createdAt,managementNotification:'FRONT_DESK',requiredActions:['Record warning'],evidenceReferences:[],witnessReferences:[],actionsTaken:[],outcome:'OPEN',previousIncidentIds:[],blacklistReview:'NOT_REQUIRED'}};
const action={type:'RECORD_VERBAL_WARNING' as const,note:'Warning recorded after speaking with the guest.'};
const command={operationId:'warning-1',expectedVersion:0};
const initial=()=>({operatingDate:operatingDateFor(),publishedRoster:null,guestCases:[structuredClone(original),{...structuredClone(original),id:'sibling'}],tasks:[],simulatedPayload:''});
let state=initial(),revision=10;
const wire:{route:string;method:string;out:number;received:number}[]=[];
type Audit={id:string;actor:string;entity_id:string;person_id:string;occurred_at:string;payload_json:{operationId:string;actorUserId:string}};
const events=new Map<string,Audit>();
let failAudit=false,conflict=false;
let alterReceipt:((receipt:ReturnType<typeof doc>)=>void)|undefined;
type RequirementRow={id:string;requirement_key:string;source_ref:string;source:string;status:string;updated_at:string;policy_json:{guestCaseVersion:number}};
const requirements=new Map<string,RequirementRow>();
let toolsState:Record<string,unknown>={};
const doc=()=>({scope:'house',revision,state,updatedAt:user.createdAt,updatedBy:'Prior'});
const run=(operationId='warning-1',expectedVersion=0)=>withHumanAttribution(async()=>{
 captureAuthenticatedActor(user);return actOnGuestConductCase(original.id,action,user,{operationId,expectedVersion});
})();
beforeEach(()=>{
 for(const name of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(name,'');
 vi.stubEnv('SUPABASE_URL','https://warning.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 state=initial();revision=10;events.clear();wire.length=0;failAudit=false;conflict=false;alterReceipt=undefined;reconcile.mockReset().mockResolvedValue(undefined);
 requirements.clear();toolsState={standards:[],checklists:[],people:[],scheduleAssignments:[]};
 const date=operatingDateFor();
 stock.queue.mockReset().mockResolvedValue({date,turnover:[],arrivalReadiness:[]});
 stock.today.mockReset().mockResolvedValue({sync:{freshness:'LIVE'},data:{date,inHouse:[],departures:[],housekeeping:[]}});
 vi.spyOn(console,'info').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  const parsed=new URL(url);if(parsed.origin!=='https://warning.synthetic.invalid')throw Error('Non-fixture network denied.');
  const route=parsed.pathname.split('/').at(-1)!,method=init.method||'GET',body=String(init.body||'');
  let response:unknown,status=200;
  if(route==='houseos_get_operational_house'&&method==='GET')response=doc();
  else if(route==='houseos_save_shared_document'&&method==='POST'){
   const input=JSON.parse(body);
   if(conflict){revision++;conflict=false;state.guestCases[1].detail='Concurrent sibling update';}
   if(input.p_expected_revision!==revision)response={ok:false,current:doc()};
   else{state=input.p_state;revision++;let receipt=doc();if(alterReceipt){receipt=structuredClone(receipt);alterReceipt(receipt);}response={ok:true,document:receipt};}
  }else if(route==='houseos_shared_documents'&&method==='GET'){
   const scope=parsed.searchParams.get('scope')?.slice(3);
   const source:Record<string,unknown>=scope==='house'?state:scope==='tools'?toolsState:{};
   const row:Record<string,unknown>={scope,revision,updated_at:user.createdAt,updated_by:user.displayName};
   for(const col of (parsed.searchParams.get('select')||'').split(',')){
    if(col==='*')row.state_json=source;
    const field=/^(field\d+):state_json->([\w-]+)$/.exec(col);if(field)row[field[1]]=source[field[2]]??null;
   }
   response=[row];
  }else if(route==='houseos_current_commissioning_baseline'&&method==='GET'){
   response={schemaVersion:1,propertyId:'8335835769864192',proofs:[]};
  }else if(route==='houseos_requirements'){
   const key=parsed.searchParams.get('requirement_key')?.slice(3);
   const refs=parsed.searchParams.get('source_ref')?.match(/^in\.\((.*)\)$/)?.[1];
   if(method==='GET')response=[...requirements.values()].filter(r=>(!key||r.requirement_key===key)&&(!refs||refs===JSON.stringify(r.source_ref))).sort((a,b)=>a.id.localeCompare(b.id));
   else if(method==='POST'||method==='PATCH'){
    const row=JSON.parse(body) as RequirementRow,old=requirements.get(row.requirement_key);
    if(method==='PATCH'&&(!old||parsed.searchParams.get('updated_at')!=='eq.'+old.updated_at||parsed.searchParams.get('policy_json')!=='eq.'+JSON.stringify(old.policy_json)))response=[];
    else {requirements.set(row.requirement_key,row);response=[row];}
   }else throw Error('Unexpected fixture requirement method');
  }else if(route==='houseos_operational_events'&&method==='POST'){
   const row=JSON.parse(body) as Audit;
   if(!row.id)throw Error('Missing audit identity');
   if(failAudit){failAudit=false;status=503;response={message:'Synthetic failed audit'};}
   else if(events.has(row.id)){status=409;response={message:'Synthetic duplicate'};}
   else{events.set(row.id,row);response=null;}
  }else if(route==='houseos_operational_events'&&method==='GET'&&parsed.searchParams.has('id')){
   const row=events.get(parsed.searchParams.get('id')!.slice(3));response=row?[row]:[];
  }else throw Error('Unexpected synthetic request '+route);
  const json=JSON.stringify(response);wire.push({route,method,out:Buffer.byteLength(body),received:Buffer.byteLength(json)});
  return new Response(json,{status,headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});

it('reuses one complete canonical read with identical attributed House CAS payload and receipt',async()=>{
 const large=13_500_000;
 const samples:{mode:string;elapsedMs:number;gets:number;sourceBytes:number;writeBytes:number;receiptBytes:number}[]=[];
 for(const mode of ['original','warning','warning','original','original','warning']){
  state=initial();state.simulatedPayload='x'.repeat(large);revision=10;wire.length=0;
  const started=performance.now();
  await withHumanAttribution(async()=>{
   captureAuthenticatedActor(user);
   const bound=mode==='warning'?await readHouseForVerbalWarning(original.id):null;
   const before=bound?bound.document:await getSharedDocument('house');
   const persisted=before!.state as RuntimeState;
   const next=applyCaseTransition(persisted.guestCases[0],action,command,user,'2026-12-02T18:00:00.000Z');
   const result=bound?await bound.save(next,user.displayName):await saveSharedDocument('house',{...persisted,guestCases:[next,persisted.guestCases[1]]},before!.revision,user.displayName);
   expect(result.ok).toBe(true);
  })();
  const elapsedMs=Math.round(performance.now()-started);
  const reads=wire.filter(row=>row.route==='houseos_get_operational_house'),writes=wire.filter(row=>row.route==='houseos_save_shared_document');
  expect(writes).toHaveLength(1);
  samples.push({mode,elapsedMs,gets:reads.length,sourceBytes:reads.reduce((n,r)=>n+r.received,0),writeBytes:writes[0].out,receiptBytes:writes[0].received});
  expect(state.guestCases[0].lifecycleHistory?.at(-1)).toMatchObject({operationId:command.operationId,actorId:user.id});
  expect(state.guestCases[1]).toEqual(initial().guestCases[1]);
 }
 for(const row of samples){expect(row.gets).toBe(row.mode==='original'?2:1);expect(row.sourceBytes).toBe(row.gets*samples[1].sourceBytes);expect(row.writeBytes).toBe(samples[0].writeBytes);expect(row.receiptBytes).toBe(samples[0].receiptBytes);}
 console.log('SYNTHETIC_WARNING_STORAGE',JSON.stringify(samples));
});
it('re-reads and reapplies only the original case after an explicit CAS conflict',async()=>{
 conflict=true;const result=await run();
 expect(result.lifecycleVersion).toBe(1);expect(state.guestCases[1].detail).toBe('Concurrent sibling update');
 expect(wire.filter(row=>row.route==='houseos_get_operational_house')).toHaveLength(2);
 expect(wire.filter(row=>row.route==='houseos_save_shared_document')).toHaveLength(2);
 expect(events.size).toBe(1);expect([...events.values()][0].payload_json.actorUserId).toBe(user.id);
});
it('measures the actual managed reconciliation requests against the same saved House, tools and requirements',async()=>{
 const engine=await vi.importActual<typeof import('@/server/requirement-engine')>('@/server/requirement-engine');
 state.simulatedPayload='x'.repeat(13_500_000);toolsState.eventPlans=[{id:'synthetic-plan',detail:'x'.repeat(4_800_000)}];
 await engine.reconcileRequirements();
 const targetBefore=structuredClone(requirements);
 const sibling=[...requirements.values()].find(r=>r.source_ref==='sibling')!;
 for(let i=0;i<80;i++){const key='independent-'+i;targetBefore.set(key,{...sibling,id:key,source_ref:key,requirement_key:key});}
 state.guestCases[0]=applyCaseTransition(original,action,command,user,'2026-12-02T18:00:00Z');
 const samples:{mode:string;elapsedMs:number;requests:number;out:number;received:number;fullHouse:number;pms:number}[]=[];
 for(const mode of ['original','warning','warning','original','original','warning']){
  requirements.clear();for(const [key,r] of targetBefore)requirements.set(key,structuredClone(r));
  events.clear();wire.length=0;stock.queue.mockClear();stock.today.mockClear();
  const start=performance.now();
  if(mode==='original')await engine.reconcileRequirements();else await engine.reconcileVerbalWarningRequirements(original.id);
  const elapsedMs=Math.round(performance.now()-start);
  samples.push({mode,elapsedMs,requests:wire.length,out:wire.reduce((n,r)=>n+r.out,0),received:wire.reduce((n,r)=>n+r.received,0),
   fullHouse:wire.filter(r=>r.route==='houseos_get_operational_house').length,pms:stock.queue.mock.calls.length+stock.today.mock.calls.length});
  expect([...requirements.values()].find(r=>r.source_ref===original.id)?.policy_json.guestCaseVersion).toBe(1);
  expect(requirements.get(sibling.requirement_key)).toEqual(sibling);
 }
 for(const s of samples){
  if(s.mode==='original'){expect(s.fullHouse).toBe(2);expect(s.pms).toBeGreaterThan(0);}
  else{expect(s.fullHouse).toBe(0);expect(s.pms).toBe(0);expect(s.received).toBeLessThan(samples[0].received/10);}
 }
 console.log('SYNTHETIC_WARNING_RECONCILIATION',JSON.stringify(samples));
});
it.each(['reconciliation','audit'])('a durable warning and unconfirmed %s can complete once on same-operation replay',async stage=>{
 if(stage==='audit')failAudit=true;else reconcile.mockRejectedValueOnce(Error('Synthetic failed reconciliation'));
 await expect(run()).rejects.toMatchObject({name:'GuestCaseFollowUpPending',caseRecord:{lifecycleVersion:1}});
 expect(state.guestCases[0].conduct?.actionsTaken).toHaveLength(1);expect(events.size).toBe(0);
 const firstTime=state.guestCases[0].lifecycleHistory![0].at;
 await run();await run();expect(events.size).toBe(1);expect(revision).toBe(11);
 expect([...events.values()][0]).toMatchObject({occurred_at:firstTime,person_id:user.id,payload_json:{operationId:'warning-1',actorUserId:user.id}});
 await run('warning-2',1);expect(events.size).toBe(2);expect(revision).toBe(12);
 await run();expect(events.size).toBe(2);expect(revision).toBe(12);
});
it('does not duplicate the separate audit from a previous software version',async()=>{
 await run();const old=state.guestCases[0].lifecycleHistory![0];delete old.warningAudit;
 wire.length=0;await run();expect(events.size).toBe(1);expect(wire.map(row=>row.route)).toEqual(['houseos_get_operational_house']);
});
it.each(['scope','revision','identity','actor','note','duplicate'])('an accepted response with the wrong %s cannot confirm or replay the House write',async field=>{
 alterReceipt=receipt=>{
  const row=receipt.state.guestCases[0],entry=row.lifecycleHistory![0];
  if(field==='scope')receipt.scope='tools';
  if(field==='revision')receipt.revision++;
  if(field==='identity')entry.operationId+='-wrong';
  if(field==='actor')entry.actorId+='-wrong';
  if(field==='note')row.conduct!.actionsTaken[0].note+=' changed';
  if(field==='duplicate')receipt.state.guestCases.push(structuredClone(row));
 };
 await expect(run()).rejects.toThrow(/could not be verified/);expect(reconcile).not.toHaveBeenCalled();expect(events.size).toBe(0);
 expect(wire.filter(row=>row.route==='houseos_save_shared_document')).toHaveLength(1);
});
it('confirms one racing original/replay audit from the real SQLite adapter, with TEXT payload decoding',async()=>{
 for(const name of ['SUPABASE_URL','SUPABASE_SECRET_KEY','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(name,'');
 vi.stubEnv('HOUSEOS_DB_PATH',':memory:');
 const event={id:'synthetic-first-warning',propertyId:'8335835769864192',eventType:'GUEST_CONDUCT_RECORD_VERBAL_WARNING',source:'GUEST_CONDUCT',sourceRef:'first',entityType:'GUEST_CASE',entityId:'first',personId:user.id,actor:user.displayName,payload:{operationId:'warning-1'}};
 const audit=()=>appendOperationalEventOnce(event,'replayed-operation');
 // Model the replay winning the insert; the original sees a unique conflict.
 await audit();await expect(appendOperationalEventOnce(event,'new-operation')).resolves.toMatchObject({id:event.id,payload:event.payload});
 await expect(audit()).resolves.toMatchObject({id:event.id,payload:event.payload});
 await expect(appendOperationalEventOnce({...event,payload:{operationId:'different'}},'replayed-operation')).rejects.toThrow(/conflicts/);
 expect(await listOperationalEvents({entityId:'first'})).toHaveLength(1);
});
it('keeps canonical physical evidence protected and rejects a different case',async()=>{
 const bound=await readHouseForVerbalWarning(original.id),next=applyCaseTransition(original,action,command,user,user.createdAt);
 await expect(bound.save({...next,id:'sibling'},user.displayName)).rejects.toThrow(/unique saved/);
 await expect(bound.save({...next,roomMovePhysicalReconciliations:[{id:'forged-proof'}]} as unknown as GuestCase,user.displayName)).rejects.toThrow(/only the authorized/i);
 expect(wire.map(row=>row.route)).toEqual(['houseos_get_operational_house']);
});
