import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {cloudbedsTurnoverStandardV1} from '@/config/operations/stayover-bathroom';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import {GET} from '@/app/api/integrations/cloudbeds/operations/route';
const m=vi.hoisted(()=>({queue:{} as CloudbedsWorkQueue,rows:[] as any[],work:{} as any,standards:[] as any[],posts:[] as any[],events:[] as any[],reads:[] as string[],raceVerified:false}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW'],properties:['8335835769864192']})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>({id:'synthetic-reader'}),getSharedDocument:async(scope:string)=>{m.reads.push(scope);return{state:scope==='tools'?{standards:m.standards,people:[],scheduleAssignments:[]}:m.work}}}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>m.queue}));
vi.mock('@/server/room-move-work-state',()=>({persistRoomMoveWorkInvalidations:async()=>undefined}));
const makeQueue=(date='2026-10-19'):CloudbedsWorkQueue=>({ok:true,date,asOf:date+'T06:00:01.000Z',sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:1,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[{id:'turnover-'+date+'-synthetic-unit',kind:'TURNOVER',reservationID:'synthetic-stay',guestName:'Synthetic',roomID:'synthetic-unit',roomName:'8 - bed 2',houseRoomId:'room-8',mappingConfidence:'EXACT_LABEL',units:1,priority:'STANDARD',ownerFunction:'Cleaning',dueAt:'Today',outcome:'Independently ready',evidence:'Synthetic release',workReleased:true,roomOccupied:false,sourceObservedAt:date+'T06:00:01.000Z'}],arrivalReadiness:[]});
const raw=()=>cloudbedsCandidates(m.queue.turnover[0],{status:'OPEN',evidence:[]},{standards:m.standards},false)[0];
const dbrow=(r:ReturnType<typeof raw>)=>({id:r.id,requirement_key:r.key,property_id:r.propertyId,source:r.source,source_ref:r.sourceRef,subject_type:r.subjectType,subject_id:r.subjectId,observation:r.observation,required_outcome:r.requiredOutcome,priority:r.priority,status:r.status,owner_function:r.ownerFunction,assigned_person_id:r.assignedPersonId,deadline:r.deadline,room_id:r.roomId,policy_json:r.policy,evidence_ids:r.evidenceIds,verification_json:r.verification,created_at:r.createdAt,updated_at:r.updatedAt});
beforeEach(()=>{
 m.queue=makeQueue();m.rows=[];m.work={};m.standards=[structuredClone(cloudbedsTurnoverStandardV1)];m.posts=[];m.events=[];m.reads=[];m.raceVerified=false;
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(input:string,init:RequestInit={})=>{
  const url=new URL(input),method=init.method||'GET',body=init.body?JSON.parse(String(init.body)):null;
  if(url.pathname.endsWith('/houseos_requirements')){
   if(method==='GET'){let rows=[...m.rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);const key=url.searchParams.get('requirement_key'),cursor=url.searchParams.get('id');if(key)rows=rows.filter(r=>r.requirement_key===key.slice(3));if(cursor?.startsWith('gt.'))rows=rows.filter(r=>r.id>cursor.slice(3));return Response.json(structuredClone(rows.slice(0,Number(url.searchParams.get('limit')||500))));}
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
describe('C503 canonical turnover ordering',()=>{
 it('reproduces a new subject with no row, establishes it before Three-S and returns the unchanged feed',async()=>{
  expect(m.rows).toHaveLength(0);const response=await GET();expect(response.status).toBe(200);expect(await response.json()).toEqual(m.queue);
  expect(m.rows).toHaveLength(1);expect(m.rows[0]).toMatchObject({source_ref:m.queue.turnover[0].id,policy_json:{standardId:'std-cloudbeds-turnover',standardVersion:1},status:'OPEN'});
  expect(m.posts[0].prefer).toContain('ignore-duplicates');expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('uses the queue operating date across midnight, without rewriting yesterday',async()=>{
  m.queue=makeQueue('2026-10-18');const yesterday=dbrow(raw());m.rows=[structuredClone(yesterday)];m.queue=makeQueue('2026-10-19');
  expect((await GET()).status).toBe(200);expect(m.rows.find(r=>r.id===yesterday.id)).toEqual(yesterday);expect(m.rows).toHaveLength(2);
  expect(m.reads).toContain('housekeeping-2026-10-19');expect(m.reads).not.toContain('housekeeping-2026-10-18');
 });
 it('simultaneous synchronization creates one canonical key and one creation receipt',async()=>{
  const responses=await Promise.all([GET(),GET()]);expect(responses.map(r=>r.status)).toEqual([200,200]);
  expect(m.rows).toHaveLength(1);expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('preserves existing VERIFIED identity, assignment, evidence, verification and policy',async()=>{
  const row={...dbrow(raw()),status:'VERIFIED',assigned_person_id:'synthetic-person',evidence_ids:['inspection'],verification_json:{result:'VERIFIED',verifiedBy:'Synthetic verifier'},satisfied_at:'2026-10-19T06:00:02Z'};
  m.rows=[structuredClone(row)];expect((await GET()).status).toBe(200);expect(m.rows).toEqual([row]);expect(m.posts).toHaveLength(0);
 });
 it('does not reset or rewrite an unrelated 1,867-row legacy population',async()=>{
  const base=dbrow(raw());m.rows=Array.from({length:1867},(_,i)=>({...base,id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),requirement_key:'synthetic-retained-'+i,source_ref:'turnover-2026-10-18-retained-'+i,policy_json:{source:'SOURCE_TRUTH'},assigned_person_id:'synthetic-retained-owner'}));
  const retained=structuredClone(m.rows);expect((await GET()).status).toBe(200);expect(m.rows.slice(0,1867)).toEqual(retained);expect(m.rows).toHaveLength(1868);
  expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(1);
 });
 it('does not overwrite verification completed between the initial read and insert',async()=>{
  m.raceVerified=true;expect((await GET()).status).toBe(200);expect(m.rows).toHaveLength(1);
  expect(m.rows[0]).toMatchObject({status:'VERIFIED',assigned_person_id:'synthetic-assignee',evidence_ids:['synthetic-inspection'],verification_json:{verifiedBy:'Synthetic verifier'}});
  expect(m.events.filter(e=>e.event_type==='REQUIREMENT_CREATED')).toHaveLength(0);
 });
 it.each(['missing Standard','wrong version','cancelled','legacy unbound'])('keeps invalid governed linkage closed: %s',async reason=>{
  if(reason==='missing Standard')m.standards=[];
  if(reason==='wrong version')m.standards[0].version=2;
  if(reason==='cancelled')m.rows=[{...dbrow(raw()),status:'CANCELLED'}];
  if(reason==='legacy unbound')m.rows=[{...dbrow(raw()),requirement_key:'synthetic-legacy',policy_json:{source:'SOURCE_TRUTH'},status:'OPEN'}];
  const before=structuredClone(m.rows);expect((await GET()).status).toBe(503);expect(m.rows).toEqual(before);
  expect(m.events).toHaveLength(0);
 });
 it('does not create work from stale, held, occupied or unmapped source',async()=>{
  m.queue.sourceFreshness='STALE';expect((await GET()).status).toBe(503);expect(m.posts).toHaveLength(0);
  m.queue=makeQueue();m.queue.turnover[0].roomOccupied=true;expect((await GET()).status).toBe(200);expect(m.posts).toHaveLength(0);
  m.queue.turnover[0].roomOccupied=false;m.queue.turnover[0].workReleased=false;expect((await GET()).status).toBe(200);expect(m.posts).toHaveLength(0);
  m.queue.turnover[0].workReleased=true;m.queue.turnover[0].mappingConfidence='UNMAPPED';expect((await GET()).status).toBe(200);expect(m.posts).toHaveLength(0);
 });
});
