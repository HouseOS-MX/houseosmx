import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,document,requirement,preview,execute,PROPERTY,id} from './commissioning-reset-fixture';
const f=vi.hoisted(()=>({db:null as PGlite|null,docs:{} as Record<string,any>,rows:[] as any[],events:[] as any[],queue:{} as any,today:{} as any,allowed:true}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:f.allowed?'ALL':['HOUSEKEEPING_VIEW'],properties:['8335835769864192']}),permissionDenied:()=>Response.json({error:'denied'},{status:403})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>({id:'synthetic-cleaner',displayName:'Synthetic Cleaner',userCode:'98'}),
 getSharedDocument:async(scope:string)=>structuredClone(f.docs[scope]||null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs[s]).map(s=>[s,structuredClone(f.docs[s])])),
 saveSharedDocument:async(scope:string,state:any,revision:number)=>{if((f.docs[scope]?.revision||0)!==revision)return{ok:false,document:f.docs[scope]};const doc={scope,state:structuredClone(state),revision:revision+1};f.docs[scope]=doc;return{ok:true,document:doc};},
}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>f.queue,getCloudbedsOperationsContext:async()=>({queue:f.queue,today:f.today})}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>f.today}));
vi.mock('@/server/binding-store',()=>({
 listAllRequirements:async(input:any)=>structuredClone(f.rows.filter(r=>!input.sourceRefs||input.sourceRefs.includes(r.sourceRef))),
 getRequirementById:async(id:string)=>structuredClone(f.rows.find(r=>r.id===id)||null),getRequirementByKey:async(key:string)=>structuredClone(f.rows.find(r=>r.key===key)||null),
 upsertRequirement:async(row:any)=>{f.rows=f.rows.map(r=>r.id===row.id?structuredClone(row):r);return row;},
 readCommissioningBaselineProof:async()=>(await f.db!.query<any>('select houseos_current_commissioning_baseline($1) v',['8335835769864192'])).rows[0].v,
 appendOperationalEvent:async(event:any)=>{f.events.push(event);await f.db!.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json) values(gen_random_uuid(),now(),$1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)",[event.propertyId,event.eventType,event.source,event.sourceRef,event.entityType,event.entityId,event.requirementId,event.actor,JSON.stringify(event.payload||{})]);},
}));
import {POST} from '@/app/api/housekeeping/work/route';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {cloudbedsTurnoverStandardV1} from '@/config/operations/stayover-bathroom';
let day:string;
beforeAll(async()=>{f.db=await fixtureDatabase();await f.db.exec(readFileSync('database/proposals/commissioning_full_baseline.sql','utf8'));},30000);
afterAll(()=>f.db?.close());
beforeEach(async()=>{
 await f.db!.exec('truncate houseos_shared_documents,houseos_requirements,houseos_operational_events,houseos_users cascade');await reset(f.db!);f.allowed=true;f.events=[];
 day=(await f.db!.query<any>("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '7 hours','YYYY-MM-DD') d")).rows[0].d;const at=new Date().toISOString(),workId='turnover-'+day+'-UNIT-A';
 f.docs={house:{revision:1,state:{operatingDate:day,rooms:{},guestCases:[]}},tools:{revision:1,state:{people:[],standards:[],scheduleAssignments:[]}},['housekeeping-'+day]:{revision:1,state:{}},'requirement-lifecycle-v1':{revision:1,state:{controls:{}}}};
 f.queue={date:day,asOf:at,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[{id:workId,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'UNIT-A',houseRoomId:'room-1',mappingConfidence:'EXACT_ID',workReleased:true,roomOccupied:false,sourceObservedAt:at,reservationID:'synthetic-A',roomName:'Synthetic bed A',outcome:'Physically clean the bed',priority:'NORMAL'}],arrivalReadiness:[]};
 f.today={data:{date:day,asOf:at,property:{id:PROPERTY},counts:{housekeepingAvailable:true},housekeeping:[],inHouse:[]},sync:{freshness:'LIVE',syncedAt:at}};
 f.docs.tools.state.standards=[cloudbedsTurnoverStandardV1];
 const r={...cloudbedsCandidates(f.queue.turnover[0],{status:'OPEN',evidence:[]},f.docs.tools.state,false)[0],id:id(1)};f.rows=[r];
 await document(f.db!,'house',f.docs.house.state);await requirement(f.db!,1,{requirement_key:r.key,source:r.source,source_ref:r.sourceRef,subject_type:r.subjectType,subject_id:r.subjectId,observation:r.observation,required_outcome:r.requiredOutcome,priority:r.priority,status:r.status,owner_function:r.ownerFunction,room_id:r.roomId,policy_json:r.policy,created_at:r.createdAt,updated_at:r.updatedAt},false);
 await execute(f.db!,(await preview(f.db!)).token);f.docs['commissioning-reset-v1:'+PROPERTY]={revision:1,state:{baseline:{schemaVersion:1}}};
});
const post=()=>POST(new Request('https://synthetic.invalid/api/housekeeping/work',{method:'POST',body:JSON.stringify({date:day,workId:f.queue.turnover[0].id,action:'START'})}));
it('real START passes fresh physical/permission checks after reporting retirement and actual attributed audit reactivates the alert',async()=>{
 expect((await getCurrentRequirementPopulation()).current).toHaveLength(0);
 const response=await post();expect(response.status,JSON.stringify(await response.clone().json())).toBe(200);expect((await response.json()).workState.status).toBe('IN_PROGRESS');expect(f.events.map(e=>e.eventType)).toContain('REQUIREMENT_START_ACTION');
 const proofs=(await f.db!.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v.proofs;expect(proofs).toHaveLength(0);expect((await getCurrentRequirementPopulation()).current.map(r=>r.id)).toContain(id(1));
});
it.each(['permission','occupied','release','physical block','stale source'])('retirement does not bypass %s restrictions',async guard=>{
 if(guard==='permission')f.allowed=false;if(guard==='occupied')f.queue.turnover[0].roomOccupied=true;if(guard==='release')f.queue.turnover[0].workReleased=false;if(guard==='physical block')f.queue.turnover[0].roomBlocked=true;if(guard==='stale source')f.queue.sourceFreshness='STALE';
 expect((await post()).status).toBe(guard==='permission'?403:409);expect(f.docs['housekeeping-'+day].state).toEqual({});expect(f.events).toHaveLength(0);
});
