import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {cloudbedsTurnoverStandardV1} from '@/config/operations/stayover-bathroom';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsCandidates,syncCloudbedsHousekeepingCandidates} from '@/server/requirement-engine';
import {readCurrentTurnoverThreeS,syncTurnoverThreeSIfActivated} from '@/server/turnover-three-s';
import {refreshTurnoverSource} from '@/server/turnover-source-refresh';
import {withCanonicalSourceRequest} from '@/server/canonical-refresh-diagnostics';
// The identical ordering writer now belongs to the scheduled refresh, not GET.
const refreshResponse=async()=>withCanonicalSourceRequest(async()=>Response.json(await refreshTurnoverSource(m.queue)));
const m=vi.hoisted(()=>({queue:{} as CloudbedsWorkQueue,rows:[] as any[],work:{} as any,standards:[] as any[],posts:[] as any[],events:[] as any[],reads:[] as string[],raceVerified:false,requests:[] as any[],requirementGets:0,failReadFrom:Infinity}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW'],properties:['8335835769864192']})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>({id:'synthetic-reader'}),getSharedDocument:async(scope:string)=>{m.reads.push(scope);return{state:scope==='tools'?{standards:m.standards,people:[],scheduleAssignments:[]}:m.work}}}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>m.queue}));
vi.mock('@/server/room-move-work-state',()=>({persistRoomMoveWorkInvalidations:async()=>undefined}));
const makeQueue=(date='2026-10-19'):CloudbedsWorkQueue=>({ok:true,date,asOf:date+'T06:00:01.000Z',sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:'turnover-'+date+'-synthetic-unit',kind:'TURNOVER',reservationID:'synthetic-stay',guestName:'Synthetic',roomID:'synthetic-unit',roomName:'8 - bed 2',houseRoomId:'room-8',mappingConfidence:'EXACT_LABEL',units:1,priority:'STANDARD',ownerFunction:'Cleaning',dueAt:'Today',outcome:'Independently ready',evidence:'Synthetic release',workReleased:true,roomOccupied:false,sourceObservedAt:date+'T06:00:01.000Z'}],arrivalReadiness:[]});
const raw=()=>cloudbedsCandidates(m.queue.turnover[0],{status:'OPEN',evidence:[]},{standards:m.standards},false)[0];
const dbrow=(r:ReturnType<typeof raw>)=>({id:r.id,requirement_key:r.key,property_id:r.propertyId,source:r.source,source_ref:r.sourceRef,subject_type:r.subjectType,subject_id:r.subjectId,observation:r.observation,required_outcome:r.requiredOutcome,priority:r.priority,status:r.status,owner_function:r.ownerFunction,assigned_person_id:r.assignedPersonId,deadline:r.deadline,room_id:r.roomId,policy_json:r.policy,evidence_ids:r.evidenceIds,verification_json:r.verification,created_at:r.createdAt,updated_at:r.updatedAt});
const history=(count=5908)=>{const base=dbrow(raw());return Array.from({length:count},(_,i)=>({...base,id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),requirement_key:'synthetic-history-'+i,source_ref:'turnover-2026-10-18-history-'+i,policy_json:{source:'SOURCE_TRUTH'},status:'VERIFIED',evidence_ids:['retained-'+i]}));};
const requestStats=()=>{const gets=m.requests.filter(r=>r.table==='houseos_requirements'&&r.method==='GET'),pages=gets.filter(r=>r.url.searchParams.get('limit')==='500');return{requirementPages:pages.length,requirementRows:pages.reduce((sum,r)=>sum+(r.returned||0),0),requirementPosts:m.posts.length,requirementKeyGets:gets.length-pages.length,allGets:m.requests.filter(r=>r.method==='GET').length,allPosts:m.requests.filter(r=>r.method==='POST').length,allPatches:m.requests.filter(r=>r.method==='PATCH').length,total:m.requests.length};};
beforeEach(()=>{
 m.queue=makeQueue();m.rows=[];m.work={};m.standards=[structuredClone(cloudbedsTurnoverStandardV1)];m.posts=[];m.events=[];m.reads=[];m.raceVerified=false;m.requests=[];m.requirementGets=0;m.failReadFrom=Infinity;
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(input:string,init:RequestInit={})=>{
  const url=new URL(input),method=init.method||'GET',body=init.body?JSON.parse(String(init.body)):null;
  const request={url,method,table:url.pathname.split('/').at(-1),returned:0};m.requests.push(request);
  if(url.pathname.endsWith('/houseos_requirements')){
   if(method==='GET'){
    if(++m.requirementGets>=m.failReadFrom)return Response.json({message:'Synthetic incomplete canonical read'},{status:503});
    let rows=[...m.rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const key=url.searchParams.get('requirement_key'),cursor=url.searchParams.get('id'),property=url.searchParams.get('property_id'),source=url.searchParams.get('source'),filter=url.searchParams.get('source_ref');
    if(property)rows=rows.filter(r=>r.property_id===property.slice(3));if(source)rows=rows.filter(r=>r.source===source.slice(3));
    if(filter){const refs=JSON.parse('['+filter.slice(4,-1)+']');rows=rows.filter(r=>refs.includes(r.source_ref));}
    if(key)rows=rows.filter(r=>r.requirement_key===key.slice(3));if(cursor?.startsWith('gt.'))rows=rows.filter(r=>r.id>cursor.slice(3));
    const page=rows.slice(0,Number(url.searchParams.get('limit')||500));request.returned=page.length;return Response.json(structuredClone(page));
   }
   if(method==='POST'){m.posts.push({body,prefer:(init.headers as any)?.Prefer});await Promise.resolve();
    if(m.raceVerified){m.raceVerified=false;m.rows.push({...body,status:'VERIFIED',assigned_person_id:'synthetic-assignee',evidence_ids:['synthetic-inspection'],verification_json:{result:'VERIFIED',verifiedBy:'Synthetic verifier',verifiedAt:'2026-10-19T06:00:02Z'}});}
    if(m.rows.some(r=>r.requirement_key===body.requirement_key))return Response.json([]);
    m.rows.push(body);return Response.json([body]);
   }
   // Existing Three-S only links the graph columns, never lifecycle/evidence.
   expect(Object.keys(body).sort()).toEqual(['signal_id','standard_id']);return Response.json([]);
  }
  if(url.pathname.endsWith('/houseos_standards')&&method==='GET')return Response.json([{id:'synthetic-standard',standard_key:'std-cloudbeds-turnover'}]);
  if(url.pathname.endsWith('/houseos_operational_events')&&method==='POST')m.events.push(body);
  return Response.json(method==='POST'?[{...body,id:body.id||'synthetic-created'}]:[]);
 }));
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe('C503 scheduled canonical turnover ordering',()=>{
 it.each(['OPEN','IN_PROGRESS','SUBMITTED','VERIFIED','REJECTED'] as const)('never creates unbound turnover work for a currently occupied unit, including retained %s work',status=>{
  const occupied={...m.queue.turnover[0],roomOccupied:true},state={status,evidence:[]},before=JSON.stringify({occupied,state});
  expect(cloudbedsCandidates(occupied,state,{standards:m.standards},false)).toEqual([]);
  expect(JSON.stringify({occupied,state})).toBe(before);expect(m.requests).toHaveLength(0);
 });
 it('an occupied-to-released transition establishes one governed Requirement without an intervening unbound row',async()=>{
  const retained=history(3);m.rows=structuredClone(retained);
  const occupied={...m.queue.turnover[0],roomOccupied:true};
  await syncCloudbedsHousekeepingCandidates({items:[occupied],workState:{},tools:{standards:m.standards},operatingDate:m.queue.date});
  expect(m.rows).toEqual(retained);expect(m.posts).toHaveLength(0);
  expect((await refreshResponse()).status).toBe(200);expect(m.rows).toHaveLength(4);expect(m.rows.slice(0,3)).toEqual(retained);
  const created=m.rows[3];expect(created).toMatchObject({status:'OPEN',policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-cloudbeds-turnover',standardVersion:1,independentVerification:true}});
  const readback=await readCurrentTurnoverThreeS();expect(readback.evaluation.subjects[0]).toMatchObject({requirementId:created.id,state:'CLEANING_REQUIRED'});expect(readback.evaluation.verifiedReady).toBe(0);
  await refreshResponse();expect(m.rows).toHaveLength(4);expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('reconstructs the exact legacy-linkage error without replacing the existing unbound Requirement',async()=>{
  m.rows=[{...dbrow(raw()),requirement_key:'synthetic-legacy',policy_json:{source:'SOURCE_TRUTH'},status:'OPEN'}];const before=structuredClone(m.rows);
  await expect(syncTurnoverThreeSIfActivated(m.queue)).rejects.toMatchObject({name:'TurnoverLinkageIncompleteError',message:'Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied.',governance:{status:'INCOMPLETE',reason:'INCOMPLETE_GOVERNED_LINKAGE',linkedTurnovers:0,issues:[{reason:'LEGACY_POLICY',requirementIds:[m.rows[0].id]}]}});
  expect(m.rows).toEqual(before);expect(m.posts).toHaveLength(0);expect(m.events).toHaveLength(0);expect(m.requests.every(r=>r.method==='GET')).toBe(true);
 });
 it('an isolated approved-successor model preserves legacy history and submitted work without claiming READY',async()=>{
  const governed={...dbrow(raw()),assigned_person_id:'synthetic-cleaner',related_requirement_ids:[] as string[]},legacy={...governed,id:'synthetic-prior',requirement_key:'synthetic-legacy',policy_json:{source:'SOURCE_TRUTH'},status:'SUPERSEDED',related_requirement_ids:[governed.id]};
  governed.related_requirement_ids=[legacy.id];m.rows=[legacy,governed];m.work={[m.queue.turnover[0].id]:{status:'SUBMITTED',evidence:[],updatedAt:m.queue.asOf,updatedBy:'Synthetic cleaner'}};const before=JSON.stringify({rows:m.rows,work:m.work});
  const response=await refreshResponse();expect(await response.json()).not.toHaveProperty('turnoverGovernance');const readback=await readCurrentTurnoverThreeS();
  expect(readback.evaluation).toMatchObject({awaitingVerification:1,verifiedReady:0});expect(readback.evaluation.subjects[0].requirementId).toBe(governed.id);expect(JSON.stringify({rows:m.rows,work:m.work})).toBe(before);expect(m.posts).toHaveLength(0);
 });
 it('reproduces a new subject with no row, establishes it before Three-S and returns the unchanged feed',async()=>{
  expect(m.rows).toHaveLength(0);const response=await refreshResponse();expect(response.status).toBe(200);expect(response.headers.get('x-houseos-source-request-id')).toMatch(/^[0-9a-f-]{36}$/);expect(await response.json()).toEqual(m.queue);
  expect(m.rows).toHaveLength(1);expect(m.rows[0]).toMatchObject({source_ref:m.queue.turnover[0].id,policy_json:{standardId:'std-cloudbeds-turnover',standardVersion:1},status:'OPEN'});
  expect(m.posts[0].prefer).toContain('ignore-duplicates');expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('uses the queue operating date across midnight, without rewriting yesterday',async()=>{
  m.queue=makeQueue('2026-10-18');const yesterday=dbrow(raw());m.rows=[structuredClone(yesterday)];m.queue=makeQueue('2026-10-19');
  expect((await refreshResponse()).status).toBe(200);expect(m.rows.find(r=>r.id===yesterday.id)).toEqual(yesterday);expect(m.rows).toHaveLength(2);
  expect(m.reads).toContain('housekeeping-2026-10-19');expect(m.reads).not.toContain('housekeeping-2026-10-18');
 });
 it('simultaneous synchronization creates one canonical key and one creation receipt',async()=>{
  const responses=await Promise.all([refreshResponse(),refreshResponse()]);expect(responses.map(r=>r.status)).toEqual([200,200]);
  expect(m.rows).toHaveLength(1);expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('preserves existing VERIFIED identity, assignment, evidence, verification and policy',async()=>{
  const row={...dbrow(raw()),status:'VERIFIED',assigned_person_id:'synthetic-person',evidence_ids:['inspection'],verification_json:{result:'VERIFIED',verifiedBy:'Synthetic verifier'},satisfied_at:'2026-10-19T06:00:02Z'};
  m.rows=[structuredClone(row)];expect((await refreshResponse()).status).toBe(200);expect(m.rows).toEqual([row]);expect(m.posts).toHaveLength(0);
 });
 it('does not reset or rewrite an unrelated 1,867-row legacy population',async()=>{
  const base=dbrow(raw());m.rows=Array.from({length:1867},(_,i)=>({...base,id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),requirement_key:'synthetic-retained-'+i,source_ref:'turnover-2026-10-18-retained-'+i,policy_json:{source:'SOURCE_TRUTH'},assigned_person_id:'synthetic-retained-owner'}));
  const retained=structuredClone(m.rows);expect((await refreshResponse()).status).toBe(200);expect(m.rows.slice(0,1867)).toEqual(retained);expect(m.rows).toHaveLength(1868);
  expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('does not overwrite verification completed between the initial read and insert',async()=>{
  m.raceVerified=true;expect((await refreshResponse()).status).toBe(200);expect(m.rows).toHaveLength(1);
  expect(m.rows[0]).toMatchObject({status:'VERIFIED',assigned_person_id:'synthetic-assignee',evidence_ids:['synthetic-inspection'],verification_json:{verifiedBy:'Synthetic verifier'}});
  expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(0);
 });
 it.each(['missing Standard','wrong version','cancelled','superseded','legacy unbound'])('keeps invalid governed linkage closed: %s',async reason=>{
  if(reason==='missing Standard')m.standards=[];
  if(reason==='wrong version')m.standards[0].version=2;
  if(reason==='cancelled')m.rows=[{...dbrow(raw()),status:'CANCELLED'}];
  if(reason==='superseded')m.rows=[{...dbrow(raw()),status:'SUPERSEDED'}];
  if(reason==='legacy unbound')m.rows=[{...dbrow(raw()),requirement_key:'synthetic-legacy',policy_json:{source:'SOURCE_TRUTH'},status:'OPEN'}];
  const before=structuredClone(m.rows),response=await refreshResponse();expect(response.status).toBe(200);const body=await response.json();expect(body).toMatchObject({ok:true,turnover:m.queue.turnover,turnoverGovernance:{status:"INCOMPLETE",linkedTurnovers:0,eligibleTurnovers:1}});expect(body.turnoverGovernance.issues).toHaveLength(1);expect(m.rows).toEqual(before);
  expect(m.events).toHaveLength(0);
 });
 it('does not create work from stale, held, occupied or unmapped source',async()=>{
  m.queue.sourceFreshness='STALE';const response=await refreshResponse();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({sourceFreshness:'STALE',turnoverGovernance:{status:'INCOMPLETE'}});expect(m.posts).toHaveLength(0);
  m.queue=makeQueue();m.queue.turnover[0].roomOccupied=true;expect((await refreshResponse()).status).toBe(200);expect(m.posts).toHaveLength(0);
  m.queue.turnover[0].roomOccupied=false;m.queue.turnover[0].workReleased=false;expect((await refreshResponse()).status).toBe(200);expect(m.posts).toHaveLength(0);
  m.queue.turnover[0].workReleased=true;m.queue.turnover[0].mappingConfidence='UNMAPPED';expect((await refreshResponse()).status).toBe(200);expect(m.posts).toHaveLength(0);
 });
});

describe('C503 exact-source query bounds with retained history',()=>{
 const scopedGets=()=>m.requests.filter(r=>r.table==='houseos_requirements'&&r.method==='GET'&&r.url.searchParams.get('limit')==='500');
 const expectScoped=()=>{for(const request of scopedGets()){expect(request.url.searchParams.get('property_id')).toBe('eq.8335835769864192');expect(request.url.searchParams.get('source')).toBe('eq.CLOUDBEDS');expect(request.url.searchParams.has('status')).toBe(false);expect(request.url.searchParams.get('source_ref')).toBeTruthy();}};
 it.each([false,true])('downloads only current rows with 5,908 retained history records; missing=%s',async missing=>{
  const retained=history();m.rows=[...structuredClone(retained),...(missing?[]:[{...dbrow(raw()),status:'VERIFIED'}])];
  expect((await refreshResponse()).status).toBe(200);expect(m.rows.slice(0,5908)).toEqual(retained);expectScoped();
  expect(requestStats()).toEqual({requirementPages:2,requirementRows:missing?1:2,requirementPosts:missing?1:0,requirementKeyGets:0,allGets:8,allPosts:missing?6:4,allPatches:2,total:missing?16:14});
  expect(scopedGets().every(r=>r.url.searchParams.get('source_ref')==='in.("'+m.queue.turnover[0].id+'")')).toBe(true);
 });
 it.each([false,true])('batches 161 exact refs as 80/80/1 without rereading inside creation; missing=%s',async missing=>{
  const retained=history(),original=m.queue.turnover[0];
  m.queue.turnover=Array.from({length:161},(_,i)=>({...original,id:'turnover-2026-10-19-current-'+i,roomID:'synthetic-unit-'+i}));
  m.rows=[...structuredClone(retained),...(missing?[]:m.queue.turnover.map(item=>dbrow(cloudbedsCandidates(item,{status:'OPEN',evidence:[]},{standards:m.standards},false)[0])))];
  expect((await refreshResponse()).status).toBe(200);expect(m.rows.slice(0,5908)).toEqual(retained);expectScoped();
  const gets=scopedGets();expect(gets).toHaveLength(6);expect(gets.map(r=>JSON.parse('['+r.url.searchParams.get('source_ref').slice(4,-1)+']').length)).toEqual([80,80,1,80,80,1]);
  expect(requestStats()).toEqual({requirementPages:6,requirementRows:missing?161:322,requirementPosts:missing?161:0,requirementKeyGets:0,allGets:12,allPosts:missing?326:4,allPatches:162,total:missing?500:178});
 });
 it('uses canonical source refs, deduplicates them and excludes held/occupied/unmapped/non-Cleaning subjects',async()=>{
  const eligible={...m.queue.turnover[0],requirementSourceRef:'turnover-2026-10-19-canonical:move:A> B'};
  m.queue.turnover=[eligible,{...eligible,id:'duplicate-view'},...['held','occupied','unmapped','other'].map(kind=>({...eligible,id:kind,requirementSourceRef:kind,workReleased:kind!=='held',roomOccupied:kind==='occupied',mappingConfidence:kind==='unmapped'?'UNMAPPED' as const:'EXACT_LABEL' as const,ownerFunction:kind==='other'?'Front Desk' as const:'Cleaning' as const}))];
  m.rows=[...history(),{...dbrow(cloudbedsCandidates(eligible,{status:'OPEN',evidence:[]},{standards:m.standards},false)[0]),status:'VERIFIED'}];
  expect((await refreshResponse()).status).toBe(200);expectScoped();expect(scopedGets()).toHaveLength(2);
  expect(scopedGets().every(r=>r.url.searchParams.get('source_ref')==='in.("'+eligible.requirementSourceRef+'")')).toBe(true);expect(m.posts).toHaveLength(0);
 });
 it('the standalone creation helper also reads only its exact source refs',async()=>{
  m.rows=history();await syncCloudbedsHousekeepingCandidates({items:m.queue.turnover,workState:{},tools:{standards:m.standards},operatingDate:m.queue.date,createMissingOnly:true});
  expectScoped();expect(scopedGets()).toHaveLength(1);expect(requestStats().requirementRows).toBe(0);expect(m.posts).toHaveLength(1);
 });
 it('the read-only current Three-S path scopes VERIFIED linkage without retained history',async()=>{
  m.rows=[...history(),{...dbrow(raw()),status:'VERIFIED'}];const result=await readCurrentTurnoverThreeS();
  expect(result.evaluation.subjects[0].requirementId).toBe(m.rows.at(-1).id);expectScoped();expect(scopedGets()).toHaveLength(1);expect(requestStats().requirementRows).toBe(1);expect(m.posts).toHaveLength(0);
 });
 it('a failed later initial batch rejects the incomplete population before creating or applying anything',async()=>{
  const original=m.queue.turnover[0];m.queue.turnover=Array.from({length:81},(_,i)=>({...original,id:'turnover-2026-10-19-'+i}));m.rows=history();m.failReadFrom=2;
  const response=await refreshResponse();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({turnoverGovernance:{status:'UNAVAILABLE',linkedTurnovers:null}});expect(m.posts).toHaveLength(0);expect(m.events).toHaveLength(0);expect(m.requests.every(r=>r.method==='GET')).toBe(true);expectScoped();
 });
 it('a failed fresh post-creation read preserves committed work and reports readiness unavailable',async()=>{
  m.rows=history();m.failReadFrom=2;const response=await refreshResponse();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({turnoverGovernance:{status:'UNAVAILABLE',linkedTurnovers:null}});expect(m.posts).toHaveLength(1);expect(m.rows).toHaveLength(5909);
  expect(m.requests.filter(r=>r.table==='houseos_requirements'&&r.method==='PATCH')).toHaveLength(0);expectScoped();
 });
 it('a failed later cursor page rejects all rows for the scoped source',async()=>{
  const base=dbrow(raw());m.rows=[...history(),...Array.from({length:500},(_,i)=>({...base,id:'10000000-0000-4000-8000-'+String(i).padStart(12,'0'),requirement_key:'synthetic-version-'+i}))];m.failReadFrom=2;
  const response=await refreshResponse();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({turnoverGovernance:{status:'UNAVAILABLE',linkedTurnovers:null}});expect(m.requests.every(r=>r.method==='GET')).toBe(true);expect(scopedGets()[1].url.searchParams.get('id')).toBe('gt.10000000-0000-4000-8000-000000000499');
 });
 it('an empty eligible population performs zero Requirement reads',async()=>{
  m.rows=history();m.queue.turnover[0].workReleased=false;expect((await refreshResponse()).status).toBe(200);expect(scopedGets()).toHaveLength(0);expect(m.posts).toHaveLength(0);
 });
});
