import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {operatingDateFor} from '@/domain/operating-day';
import {applyCaseTransition} from '@/domain/guest-case-lifecycle';
import type {GuestCase,RuntimeState} from '@/domain/types';
import {actOnGuestCase} from '@/server/guest-case-service';
import {getSharedDocument,readHouseForGuestCaseAction,saveSharedDocument} from '@/server/house-store';
import {captureAuthenticatedActor,withHumanAttribution} from '@/server/human-attribution-context';
import {appendOperationalEventOnce,listOperationalEvents} from '@/server/binding-store';

const reconcile=vi.hoisted(()=>vi.fn(async(_id:string)=>{}));
const stock=vi.hoisted(()=>({queue:vi.fn(),today:vi.fn()}));
vi.mock('@/server/requirement-engine',()=>({reconcileRequirements:reconcile,reconcileRoutedGuestCaseRequirements:reconcile}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:stock.queue}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:stock.today}));
vi.mock('@/server/person-model',()=>({canonicalPersonForUser:async()=>({id:'person-synthetic'})}));

const user={id:'synthetic-operator',userCode:'23',displayName:'Synthetic Reception',role:'Reception',active:true,createdAt:'2026-09-07T12:00:00Z'};
const original:GuestCase={id:'first',time:user.createdAt,guest:'Synthetic',reservationID:'synthetic-stay',category:'Guest complaint',severity:'medium',detail:'Synthetic service complaint',guestOwner:'Front Desk',opsOwner:'Activities',status:'RECOVERY_IN_PROGRESS',followUpStatus:'NOT_REQUIRED'};
const action={type:'ROUTE_OPERATIONAL_CAUSE' as const};
const command={operationId:'route-1',expectedVersion:0};
const initial=()=>({operatingDate:operatingDateFor(),publishedRoster:null,guestCases:[structuredClone(original),{...structuredClone(original),id:'sibling'}],tasks:[],simulatedPayload:''});
let state=initial(),revision=10;
const wire:{route:string;method:string;out:number;received:number}[]=[];
type Audit={id:string;actor:string;entity_id:string;person_id:string;occurred_at:string;payload_json:{operationId:string;actorUserId:string}};
const events=new Map<string,Audit>();
let failAudit=false,conflict=false;
let injectedDelay=0;
let alterReceipt:((receipt:ReturnType<typeof doc>)=>void)|undefined;
type RequirementRow={id:string;requirement_key:string;source_ref:string;source:string;status:string;updated_at:string;policy_json:{guestCaseVersion:number}};
const requirements=new Map<string,RequirementRow>();
let toolsState:Record<string,unknown>={};
const doc=()=>({scope:'house',revision,state,updatedAt:user.createdAt,updatedBy:'Prior'});
const run=(operationId='route-1',expectedVersion=0)=>withHumanAttribution(async()=>{
 captureAuthenticatedActor(user);return actOnGuestCase(original.id,action,user,{operationId,expectedVersion});
})();
beforeEach(()=>{
 for(const name of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(name,'');
 vi.stubEnv('SUPABASE_URL','https://route.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 state=initial();revision=10;events.clear();wire.length=0;failAudit=false;conflict=false;alterReceipt=undefined;reconcile.mockReset().mockResolvedValue(undefined);
 requirements.clear();toolsState={standards:[],checklists:[],people:[],scheduleAssignments:[]};
 const date=operatingDateFor();
 stock.queue.mockReset().mockResolvedValue({date,turnover:[],arrivalReadiness:[]});
 stock.today.mockReset().mockResolvedValue({sync:{freshness:'LIVE'},data:{date,inHouse:[],departures:[],housekeeping:[]}});
 vi.spyOn(console,'info').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  const parsed=new URL(url);if(parsed.origin!=='https://route.synthetic.invalid')throw Error('Non-fixture network denied.');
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
  if(injectedDelay)await new Promise(resolve=>setTimeout(resolve,injectedDelay));
  return new Response(json,{status,headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});


it('measures the current Route cause storage stage and preserves the exact case/history',async()=>{
 state.simulatedPayload='x'.repeat(13_500_000);const before=structuredClone(state);const start=performance.now();
 const result=await run();const reads=wire.filter(r=>r.route==='houseos_get_operational_house');
 console.log('ROUTE_SAVE_BASELINE',JSON.stringify({elapsedMs:performance.now()-start,fullHouse:reads.length,sourceBytes:reads.reduce((n,r)=>n+r.received,0),requests:wire.length,bytes:wire.reduce((n,r)=>n+r.out+r.received,0)}));
 expect(result.status).toBe('WAITING_OPS');expect(result.lifecycleVersion).toBe(1);expect(state.guestCases[1]).toEqual(before.guestCases[1]);expect(state.simulatedPayload).toBe(before.simulatedPayload);
 expect(reconcile).toHaveBeenCalledOnce();expect(events.size).toBe(1);expect(reads).toHaveLength(2);expect(wire.filter(r=>r.route==='houseos_save_shared_document')).toHaveLength(1);
});
it('measures before/after complete-source reuse with identical canonical output and one final CAS',async()=>{
 const samples:Array<Record<string,number|string>>=[];let canonical='';
 for(const mode of ['original','bound','bound','original','original','bound']){
  state=initial();state.simulatedPayload='x'.repeat(13_500_000);revision=10;wire.length=0;
  const start=performance.now();
  await withHumanAttribution(async()=>{captureAuthenticatedActor(user);
   const bound=mode==='bound'?await readHouseForGuestCaseAction(original.id):null;
   const doc=bound?bound.document:await getSharedDocument('house');
   const current=doc!.state as RuntimeState;
   const next=applyCaseTransition(current.guestCases[0],action,command,user,'2026-12-02T18:00:00Z');
   const result=bound?await bound.save(next,user.displayName):await saveSharedDocument('house',{...current,guestCases:[next,current.guestCases[1]]},doc!.revision,user.displayName);
   expect(result.ok).toBe(true);
  })();
  const elapsedMs=performance.now()-start,body=JSON.stringify(state);canonical ||= body;expect(body).toBe(canonical);
  const reads=wire.filter(r=>r.route==='houseos_get_operational_house');
  expect(reads).toHaveLength(mode==='original'?2:1);expect(wire.filter(r=>r.route==='houseos_save_shared_document')).toHaveLength(1);
  samples.push({mode,elapsedMs,fullHouse:reads.length,sourceBytes:reads.reduce((n,r)=>n+r.received,0),totalBytes:wire.reduce((n,r)=>n+r.out+r.received,0)});
 }
 console.log('ROUTE_STORAGE_PAIRED',JSON.stringify(samples));
});
it('measures full reconciliation versus the exact-case path, keeping guest recovery, ops task and unrelated requirements equal',async()=>{
 const engine=await vi.importActual<typeof import('@/server/requirement-engine')>('@/server/requirement-engine');
 state.simulatedPayload='x'.repeat(13_500_000);toolsState.eventPlans=[{id:'synthetic-plan',detail:'x'.repeat(4_800_000)}];
 state.guestCases[0]={...applyCaseTransition(original,action,command,user,'2026-12-02T18:00:00Z'),opsOwner:'Synthetic recipient',operationalHandoff:{operationId:'route-1',expectedVersion:0,requirementId:'0badcafe-1111-4111-a111-111111111111',recipientPersonId:'recipient',recipientName:'Synthetic recipient',senderPersonId:'sender',senderUserId:user.id,senderName:user.displayName,requestedAt:'2026-12-02T18:00:00Z',instruction:'Check the synthetic service setup.'}};
 await engine.reconcileRequirements();const known=structuredClone(requirements),expected=JSON.stringify([...requirements.values()].map(({updated_at,...r})=>r));
 const samples:Array<Record<string,number|string>>=[];
 for(const delay of [0,100])for(const mode of ['original','routing','routing','original','original','routing']){
  requirements.clear();for(const [key,r] of known)requirements.set(key,structuredClone(r));wire.length=0;stock.queue.mockClear();stock.today.mockClear();injectedDelay=delay;
  const start=performance.now();
  if(mode==='original')await engine.reconcileRequirements();else await engine.reconcileRoutedGuestCaseRequirements(original.id);
  const elapsedMs=performance.now()-start;
  expect(JSON.stringify([...requirements.values()].map(({updated_at,...r})=>r))).toBe(expected);
  const fullHouse=wire.filter(r=>r.route==='houseos_get_operational_house').length;
  if(mode==='routing'){expect(fullHouse).toBe(0);expect(stock.queue).not.toHaveBeenCalled();expect(stock.today).not.toHaveBeenCalled();}
  samples.push({mode,delay,elapsedMs,requests:wire.length,fullHouse,bytes:wire.reduce((n,r)=>n+r.out+r.received,0)});
 }
 injectedDelay=0;console.log('ROUTE_RECONCILIATION_PAIRED',JSON.stringify(samples));
},30000);
