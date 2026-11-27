import {projectSharedRead} from './helpers/project-shared-read';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,document,requirement,preview,execute,PROPERTY,id} from './commissioning-reset-fixture';
const f=vi.hoisted(()=>({db:null as PGlite|null,docs:{} as Record<string,any>,rows:[] as any[],events:[] as any[],queue:{} as any,today:{} as any,allowed:true}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:f.allowed?'ALL':['HOUSEKEEPING_VIEW'],properties:['8335835769864192']}),permissionDenied:()=>Response.json({error:'denied'},{status:403})}));
vi.mock('@/server/house-store',()=>({
 readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async(scope:string)=>structuredClone(f.docs[scope]||null))(scope),fields),storageMode:()=> 'sqlite',
 sessionUser:async()=>({id:'synthetic-cleaner',displayName:'Synthetic Cleaner',userCode:'98'}),
 getSharedDocument:async(scope:string)=>structuredClone(f.docs[scope]||null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs[s]).map(s=>[s,structuredClone(f.docs[s])])),
 saveSharedDocument:async(scope:string,state:any,revision:number)=>{if((f.docs[scope]?.revision||0)!==revision)return{ok:false,document:f.docs[scope]};const doc={scope,state:structuredClone(state),revision:revision+1};
  if(scope==='house')await f.db!.query('update houseos_shared_documents set state_json=$1::jsonb,revision=$2 where scope=$3',[JSON.stringify(state),doc.revision,scope]);
  f.docs[scope]=doc;return{ok:true,document:doc};},
}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>f.queue,getCloudbedsOperationsContext:async()=>({queue:f.queue,today:f.today}),buildCloudbedsOperationsQueue:()=>structuredClone(f.queue)}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>f.today}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:async()=>structuredClone(f.today)}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:async()=>({moves:[]})}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>({user:{id:'synthetic-cleaner',displayName:'Synthetic Cleaner',userCode:'98',active:true},profile:{permissions:f.allowed?'ALL':['HOUSEKEEPING_VIEW'],properties:['8335835769864192']}})}));
vi.mock('@/server/binding-store',()=>({
 listAllRequirements:async(input:any)=>structuredClone(f.rows.filter(r=>!input.sourceRefs||input.sourceRefs.includes(r.sourceRef))),
 getRequirementById:async(id:string)=>structuredClone(f.rows.find(r=>r.id===id)||null),getRequirementByKey:async(key:string)=>structuredClone(f.rows.find(r=>r.key===key)||null),
 upsertRequirement:async(row:any)=>{f.rows=f.rows.map(r=>r.id===row.id?structuredClone(row):r);return row;},
 readCommissioningBaselineProof:async()=>(await f.db!.query<any>('select houseos_current_commissioning_baseline($1) v',['8335835769864192'])).rows[0].v,
 listOperationalEvents:async()=>structuredClone(f.events),
 appendOperationalEvent:async(event:any)=>{f.events.push(event);await f.db!.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,payload_json) values($10,now(),$1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)",[event.propertyId,event.eventType,event.source,event.sourceRef,event.entityType,event.entityId,event.requirementId,event.actor,JSON.stringify(event.payload||{}),event.id||randomUUID()]);},
}));
import {POST} from '@/app/api/housekeeping/work/route';
import {POST as obstructionPOST} from '@/app/api/housekeeping/obstruction/route';
import {createCleaningObstruction} from '@/domain/cleaning-obstruction';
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
 f.queue={date:day,asOf:at,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[{id:workId,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'UNIT-A',houseRoomId:'room-1',bedNumber:1,units:1,mappingConfidence:'EXACT_ID',workReleased:true,roomOccupied:false,sourceObservedAt:at,reservationID:'synthetic-A',roomName:'1 - bed 1',outcome:'Physically clean the bed',priority:'NORMAL'}],arrivalReadiness:[]};
 f.today={data:{date:day,asOf:at,property:{id:PROPERTY},counts:{housekeepingAvailable:true},housekeeping:[{roomID:'UNIT-A',roomName:'1 - bed 1',roomOccupied:false,roomBlocked:false,occupancyState:'VACANT'}],inHouse:[]},sync:{freshness:'LIVE',ageMs:1000,syncedAt:at}};
 f.docs.tools.state.standards=[cloudbedsTurnoverStandardV1];
 const r={...cloudbedsCandidates(f.queue.turnover[0],{status:'OPEN',evidence:[]},f.docs.tools.state,false)[0],id:id(1)};f.rows=[r];
 await document(f.db!,'house',f.docs.house.state);await requirement(f.db!,1,{requirement_key:r.key,source:r.source,source_ref:r.sourceRef,subject_type:r.subjectType,subject_id:r.subjectId,observation:r.observation,required_outcome:r.requiredOutcome,priority:r.priority,status:r.status,owner_function:r.ownerFunction,room_id:r.roomId,policy_json:r.policy,created_at:r.createdAt,updated_at:r.updatedAt},false);
 await execute(f.db!,(await preview(f.db!)).token);f.docs['commissioning-reset-v1:'+PROPERTY]={revision:1,state:{baseline:{schemaVersion:1}}};
});
const obstruction=(body:Record<string,unknown>)=>obstructionPOST(new Request('https://synthetic.invalid/api/housekeeping/obstruction',{method:'POST',body:JSON.stringify(body)}));
const reportCommand=()=>({action:'REPORT',date:day,workId:f.queue.turnover[0].id,operationId:'synthetic-report',reason:'GUEST_BELONGINGS',note:'Synthetic bag on the bed'});
const proofs=async()=>(await f.db!.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v.proofs;
it('the existing canonical RPC establishes absent baseline evidence and enforces property scope without a preliminary document download',async()=>{
 // Reset only this isolated PGlite fixture; canonical Production preservation
 // triggers remain intact and are exercised by the surrounding lifecycle tests.
 await f.db!.exec('truncate houseos_shared_documents');
 expect((await f.db!.query<any>('select houseos_current_commissioning_baseline($1) v',[PROPERTY])).rows[0].v).toMatchObject({schemaVersion:1,propertyId:PROPERTY,proofs:[]});
 await expect(f.db!.query('select houseos_current_commissioning_baseline($1)',['other-property'])).rejects.toThrow('Property access required');
});
async function saveHouseToDatabase(){await document(f.db!,'house',f.docs.house.state);}
it('current REPORT after baseline keeps one existing Requirement, blocks physical START and confirms attributed audit',async()=>{
 expect((await getCurrentRequirementPopulation()).current).toHaveLength(0);
 const response=await obstruction(reportCommand());expect(response.status,JSON.stringify(await response.clone().json())).toBe(200);const saved=await response.json();
 expect(saved.obstruction.requirementId).toBe(id(1));expect(f.rows).toHaveLength(1);expect(f.docs.house.state.guestCases).toHaveLength(1);expect(await proofs()).toHaveLength(0);
 expect(f.events.some(e=>e.eventType==='TURNOVER_OBSTRUCTION_REPORTED'&&e.requirementId===id(1))).toBe(true);expect((await post()).status).toBe(409);
 const again=await obstruction(reportCommand());expect(again.status).toBe(200);expect((await again.json()).duplicate).toBe(true);expect(f.events.filter(e=>e.eventType==='TURNOVER_OBSTRUCTION_REPORTED')).toHaveLength(1);
});
async function previousHold(){
 const previous=(await f.db!.query<any>("select to_char($1::date-1,'YYYY-MM-DD') d",[day])).rows[0].d,workId='turnover-'+previous+'-UNIT-A';
 const old={...f.rows[0],id:id(2),key:'old-turnover',sourceRef:workId,status:'SUPERSEDED'};f.rows.push(old);
 await requirement(f.db!,2,{requirement_key:old.key,source_ref:workId,status:'SUPERSEDED'},false);
 const row=createCleaningObstruction({id:'synthetic-old-hold',item:{...f.queue.turnover[0],id:workId},date:previous,propertyId:PROPERTY,requirementId:id(2),sourceRef:workId,reason:'GUEST_BELONGINGS',note:'Retained earlier physical hold',operationId:'old-report',actor:{id:'original-cleaner',name:'Original Cleaner'},at:previous+'T18:00:00Z'});
 f.docs.house.state.guestCases=[row];f.docs['housekeeping-'+previous]={revision:1,state:{[workId]:{status:'IN_PROGRESS',evidence:['original old photo']}}};
 f.docs['housekeeping-'+day].state[f.queue.turnover[0].id]={status:'VERIFIED',evidence:['original current photo'],acceptance:{original:'prior checks'},verifier:'Previous verifier'};
 await saveHouseToDatabase();expect(await proofs()).toHaveLength(1);return row;
}
it('old existing-hold CLEAR passes current physical proof despite reporting retirement and retains original Requirement linkage',async()=>{
 const old=await previousHold(),currentId=f.queue.turnover[0].id;
 expect((await getCurrentRequirementPopulation()).current.some(r=>r.id===id(1))).toBe(false);
 const response=await obstruction({action:'CLEAR',date:old.cleaningObstruction!.operatingDate,workId:old.cleaningObstruction!.workId,caseId:old.id,expectedVersion:1,operationId:'synthetic-old-clear',note:'Physically checked; bed is vacant and belongings removed'});
 expect(response.status,JSON.stringify(await response.clone().json())).toBe(200);const receipt=await response.json();
 expect(receipt.obstruction).toMatchObject({status:'CLEARED',requirementId:id(2),workId:old.cleaningObstruction!.workId});expect(f.rows.find(r=>r.id===id(2)).status).toBe('SUPERSEDED');expect(f.rows).toHaveLength(2);
 expect(f.docs['housekeeping-'+day].state[currentId]).toMatchObject({status:'OPEN',evidence:['original current photo']});expect(f.docs['housekeeping-'+day].state[currentId].acceptance).toBeUndefined();
 expect(f.docs.house.state.guestCases[0].cleaningObstruction.history.at(-1).workBeforeClear.currentCycle.metadata.acceptance).toEqual({original:'prior checks'});
 expect(f.events.at(-1)).toMatchObject({eventType:'TURNOVER_OBSTRUCTION_CLEARED',requirementId:id(2),sourceRef:old.cleaningObstruction!.sourceRef});
 expect((await post()).status).toBe(200);expect((await getCurrentRequirementPopulation()).current.some(r=>r.id===id(1))).toBe(true);
});
it.each(['occupied','blocked','stale','conflicting','permission'])('old CLEAR still denies %s evidence after baseline retirement',async guard=>{
 const old=await previousHold();if(guard==='occupied')f.today.data.housekeeping[0].roomOccupied=true;if(guard==='blocked')f.today.data.housekeeping[0].roomBlocked=true;if(guard==='stale')f.today.sync.ageMs=300001;if(guard==='conflicting')f.today.data.inHouse=[{status:'checked_in',assignedRooms:[{roomID:'UNIT-A'}]}];if(guard==='permission')f.allowed=false;
 const before=structuredClone(f.docs),response=await obstruction({action:'CLEAR',date:old.cleaningObstruction!.operatingDate,workId:old.cleaningObstruction!.workId,caseId:old.id,expectedVersion:1,operationId:'denied-clear',note:'Synthetic physical clearance'});
 expect(response.status).toBe(guard==='permission'?403:409);expect(f.docs).toEqual(before);expect(f.events).toHaveLength(0);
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
