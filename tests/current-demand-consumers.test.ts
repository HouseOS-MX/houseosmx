import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import {stayoverCleanStandardV2} from '@/config/operations/stayover-bathroom';
const f=vi.hoisted(()=>({rows:[] as Requirement[],house:{} as any,tools:{} as any,today:{} as any,queue:{} as any,work:{} as any,unavailable:false,workUnavailable:false,scopedUnavailable:false,reads:[] as any[]}));
vi.mock('@/server/binding-store',()=>({
 listAllRequirements:async(input:any={})=>{f.reads.push(input);if(input.sourceRefs&&f.scopedUnavailable)throw new Error('Scoped canonical read unavailable');return f.rows.filter(row=>(!input.activeOnly||!['VERIFIED','SUPERSEDED','CANCELLED'].includes(row.status))&&(!input.source||row.source===input.source)&&(!input.sourceRefs||input.sourceRefs.includes(row.sourceRef)));},
 listRequirements:async(input:any)=>f.rows.slice(0,input.limit),listOperationalEvents:async()=>[],getRequirementById:async(id:string)=>f.rows.find(row=>row.id===id),
 appendOperationalEvent:vi.fn(),appendOperationalEvents:vi.fn(),supersedeRequirementsGuarded:vi.fn(),
}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async(scope:string)=>{if(scope.startsWith('housekeeping-')&&f.workUnavailable)throw new Error('Canonical work unavailable');return{revision:1,state:scope==='house'?f.house:scope==='tools'?f.tools:scope.startsWith('housekeeping-')?f.work:{}}})(scope),fields),storageMode:()=> 'sqlite',getSharedDocument:async(scope:string)=>{if(scope.startsWith('housekeeping-')&&f.workUnavailable)throw new Error('Canonical work unavailable');return{revision:1,state:scope==='house'?f.house:scope==='tools'?f.tools:scope.startsWith('housekeeping-')?f.work:{}}},saveSharedDocument:async(_scope:string,state:any)=>({ok:true,document:{revision:2,state}})}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>{if(f.unavailable)throw new Error('Source unavailable');return f.queue;}}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>{if(f.unavailable)throw new Error('Source unavailable');return f.today;}}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:async()=>({})}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({state:{mode:'DEVELOPMENT'}})}));
vi.mock('@/server/atlas-learning-candidates',()=>({inspectLearningCandidateContext:vi.fn(),proposePhysicsLearningCandidateFromAtlas:vi.fn()}));
vi.mock('@/server/governed-physics-snapshot',()=>({buildGovernedPhysicsSnapshot:vi.fn(),governedPhysicsSelectorFromInspection:vi.fn()}));
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {getOverviewRequirementTruth} from '@/server/overview-requirement-truth';
import {getDeeperHouseReadModel} from '@/server/deeper-house';
import {executeAtlasTool} from '@/server/atlas-tools';
import {activeW35Requirements} from '@/server/w35-condition-service';
import {getRetainedControlQueue} from '@/server/control-engine';

const requirement=(id:string,ref:string,status:Requirement['status']='OPEN'):Requirement=>({id,key:id,propertyId:'8335835769864192',source:'CLOUDBEDS',sourceRef:ref,subjectType:'ROOM',subjectId:'U',roomId:'room-1',observation:'Fixture condition',requiredOutcome:'Daily service',priority:'NORMAL',status,ownerFunction:'Cleaning',policy:{source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean',evidencePolicy:[],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'NONE',escalationPolicy:[]},evidenceIds:[],createdAt:'2026-09-25T13:00:00Z',updatedAt:'2026-09-25T13:00:00Z'});
beforeEach(()=>{
 const date='2026-10-01',asOf='2026-10-01T16:00:00Z';f.unavailable=false;f.workUnavailable=false;f.scopedUnavailable=false;f.work={};f.reads=[];
 f.rows=[requirement('old','stayover:R:U:2026-09-25'),requirement('current',`stayover:R:U:${date}`),...Array.from({length:2000},(_,i)=>requirement(`history-${i}`,`history-${i}`,'SUPERSEDED'))];
 f.house={operatingDate:date,guestCases:[],tasks:[],rooms:{},handovers:[]};f.tools={standards:[stayoverCleanStandardV2],checklists:[],people:[],scheduleAssignments:[]};
 const data={ok:true,date,asOf,property:{id:'8335835769864192'},counts:{housekeepingAvailable:true},inHouse:[{reservationID:'R',guestName:'Fixture',checkIn:'2026-09-20',checkOut:'2026-10-04',assignedRooms:[{roomID:'U',roomName:'Bed'}]}],housekeeping:[{roomID:'U',roomName:'Bed',roomOccupied:true,roomCondition:'dirty',roomBlocked:false,doNotDisturb:false,refusedService:false}]};
 f.today={data,sync:{freshness:'LIVE',syncedAt:asOf}};f.queue={date,asOf,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[],arrivalReadiness:[]};
});
describe('one current population across operating consumers',()=>{
 const eightCurrent=()=>{
  const eight=Array.from({length:8},(_,i)=>({...requirement('terminal-current-'+i,'turnover-2026-10-01-UNIT-'+i,'VERIFIED'),subjectId:'room-1',policy:{...requirement('x','x').policy,standardId:'std-cloudbeds-turnover',standardVersion:1}}));
  f.rows.push(...eight);f.queue.turnover=eight.map((r,i)=>({id:r.sourceRef,roomID:'UNIT-'+i,houseRoomId:'room-1',kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,roomOccupied:false,mappingConfidence:'EXACT_ID'}));
  return eight;
 };
 it('Overview, Deeper House, Atlas and Handover control backing all inherit eight exact terminal source recoveries',async()=>{
  const eight=eightCurrent(),before=JSON.stringify(f.rows);
  const [overview,deeper,atlas,handover]=await Promise.all([getOverviewRequirementTruth(),getDeeperHouseReadModel(),executeAtlasTool('get_active_requirements',{},'authorized-actor'),getRetainedControlQueue()]);
  expect(overview.summary.active).toBe(9);expect(deeper.requirementPopulation.total).toBe(9);
  for(const id of eight.map(r=>r.id)){expect(deeper.requirements.some(r=>r.requirementId===id)).toBe(true);expect((atlas as any).items.some((r:any)=>r.requirementId===id)).toBe(true);expect(handover.items.some(r=>r.requirementId===id&&r.status==='OPEN')).toBe(true);}
  expect(JSON.stringify(f.rows)).toBe(before);
  const scoped=f.reads.filter(input=>input.sourceRefs);expect(scoped.length).toBeGreaterThan(0);expect(scoped.every(input=>input.source==='CLOUDBEDS'&&input.sourceRefs.length===8&&!input.activeOnly)).toBe(true);
  expect(f.reads.every(input=>input.activeOnly||input.sourceRefs)).toBe(true);
 });
 it('current readers preserve physical execution blocks separately from retained source closure and attention',async()=>{
  const eight=eightCurrent(),row=eight[0],before=JSON.stringify(f.rows);
  f.queue.turnover[0].roomBlocked=true;
  const [population,control,detail,room]=await Promise.all([getCurrentRequirementPopulation(),getRetainedControlQueue(),executeAtlasTool('get_requirement',{id:row.id},'authorized-actor'),executeAtlasTool('get_room',{room_id:'1'},'authorized-actor')]);
  const projected=population.current.find(x=>x.id===row.id)!;
  expect(projected.status).toBe('BLOCKED');expect(projected.currentDemand?.physicalExecutionBlocked).toBe(true);expect(population.attention.some(x=>x.id===row.id)).toBe(true);
  expect(control.items.find(x=>x.requirementId===row.id)).toMatchObject({requirementStatus:'BLOCKED',physicalExecutionBlocked:true,actionableNow:true,actionableNowMeaning:'CURRENT_ATTENTION_ONLY'});
  expect((detail as any).requirement).toMatchObject({status:'BLOCKED',currentDemand:{physicalExecutionBlocked:true}});expect((detail as any).retainedRequirement.status).toBe('VERIFIED');
  expect((room as any).requirements.find((x:any)=>x.id===row.id).currentDemand.physicalExecutionBlocked).toBe(true);expect(JSON.stringify(f.rows)).toBe(before);
 });
 it('scoped canonical failure rejects the population and missing physical work state marks consumers incomplete',async()=>{
  eightCurrent();f.scopedUnavailable=true;await expect(getCurrentRequirementPopulation()).rejects.toThrow('Scoped canonical');
  f.scopedUnavailable=false;f.workUnavailable=true;
  const overview=await getOverviewRequirementTruth();expect(overview.summary.population).toBe('INCOMPLETE');
 });
 it('a selected action uses one exact-source read, including its stored terminal row, and reuses the supplied queue',async()=>{
  const eight=eightCurrent(),sourceRef=eight[0].sourceRef;
  const population=await getCurrentRequirementPopulation({sourceRefs:[sourceRef],queue:f.queue,runtime:f.house,tools:f.tools});
  expect(population.current.map(row=>row.id)).toEqual([eight[0].id]);expect(population.current[0].currentDemand?.storedStatus).toBe('VERIFIED');
  expect(f.reads).toEqual([{propertyId:'8335835769864192',source:'CLOUDBEDS',sourceRefs:[sourceRef]}]);
 });
 it('Overview and Deeper House agree while recent historical learning stays separate',async()=>{
  const [overview,deeper]=await Promise.all([getOverviewRequirementTruth(),getDeeperHouseReadModel()]);
  expect(overview.summary.active).toBe(1);expect(deeper.requirementPopulation.total).toBe(1);expect(deeper.metrics.needsAttention).toBe(1);
  expect(deeper.requirements.map(row=>row.requirementId)).toEqual(['current']);expect(deeper.historyCoverage).toEqual({scope:'RECENT',limit:200});expect(deeper.patterns[0].title).toContain('Recent retained history');
 });
 it('Atlas active and room tools exclude historical residue; detail/history remains available',async()=>{
  const queue=await executeAtlasTool('get_active_requirements',{},'authorized-actor') as any;
  const room=await executeAtlasTool('get_room',{room_id:'1'},'authorized-actor') as any;
  const history=await executeAtlasTool('get_requirement',{id:'old'},'authorized-actor') as any;
  expect(queue.items.map((row:any)=>row.requirementId)).toEqual(['current']);expect(room.requirements.map((row:any)=>row.id)).toEqual(['current']);expect(history.requirement.id).toBe('old');
  expect(history.requirement.status).toBe('OPEN');expect(history.currentRelevance).toMatchObject({disposition:'HISTORICAL',reasonCode:'SERVICE_WINDOW_COMPLETE',actionable:false});
 });
 it('Atlas explains actual terminal history without treating retained status as current demand',async()=>{
  const detail=await executeAtlasTool('get_requirement',{id:'history-0'},'authorized-actor') as any;
  expect(detail.requirement.status).toBe('SUPERSEDED');expect(detail.currentRelevance).toMatchObject({disposition:'HISTORY',reasonCode:'TERMINAL',actionable:false});
 });
 it('Atlas case history exposes the same canonical relevance for retained records',async()=>{
  f.rows[0].guestCaseId='case';f.house.guestCases=[{id:'case',status:'RESOLVED'}];
  const result=await executeAtlasTool('get_guest_case',{id:'case'},'authorized-actor') as any;
  expect(result.requirements.map((r:any)=>r.id)).toEqual(['old']);expect(result.requirementRelevance).toMatchObject([{id:'old',disposition:'HISTORICAL'}]);
 });
 it('Housekeeping stayover current read evaluates active demand and never loads all terminal history',async()=>{
  const result=await activeW35Requirements();expect(result.map(row=>row.id)).toEqual(['current']);
  expect(f.reads.every(input=>input.activeOnly===true)).toBe(true);
 });
 it('Atlas current tasks are filtered before the presentation limit so history cannot crowd out live work',async()=>{
  f.house.tasks=[...Array.from({length:100},(_,i)=>({id:`old-task-${i}`,source:'REQUIREMENT',requirementId:'old',status:'OPEN'})),{id:'live-task',source:'REQUIREMENT',requirementId:'current',status:'OPEN'}];
  const house=await executeAtlasTool('get_house_state',{},'authorized-actor') as any;expect(house.runtimeTasks.map((row:any)=>row.id)).toEqual(['live-task']);
 });
 it('source outage preserves prior obligations and marks Overview incomplete',async()=>{
  f.unavailable=true;const population=await getCurrentRequirementPopulation(),overview=await getOverviewRequirementTruth();
  expect(population.current).toHaveLength(2);expect(population.historical).toEqual([]);expect(overview.summary.population).toBe('INCOMPLETE');const deeper=await getDeeperHouseReadModel(),atlas=await executeAtlasTool('get_active_requirements',{},'authorized-actor') as any;expect(deeper.currentRelevance).toEqual({status:'INCOMPLETE',uncertain:2});expect(atlas.currentRelevance).toEqual({status:'INCOMPLETE',uncertain:2});
 });
 it('retained complete confirmation keeps untouched past-day stayover history consistent across real read paths without claiming a live source',async()=>{
  f.today.sync.freshness='STALE';f.queue.sourceFreshness='STALE';const before=JSON.stringify(f.rows);
  const population=await getCurrentRequirementPopulation(),overview=await getOverviewRequirementTruth(),deeper=await getDeeperHouseReadModel();
  expect(population.sourceEstablished).toBe(false);expect(population.current.map(r=>r.id)).toEqual(['current']);expect(population.history.map(r=>r.id)).toEqual(['old']);
  expect(overview.summary).toMatchObject({population:'INCOMPLETE',active:1});expect(deeper.requirements.map(r=>r.requirementId)).toEqual(['current']);
  expect((await activeW35Requirements()).map(r=>r.id)).toEqual(['current']);
  const atlas=await executeAtlasTool('get_active_requirements',{},'authorized-actor') as any,history=await executeAtlasTool('get_requirement',{id:'old'},'authorized-actor') as any;
  expect(atlas.items.map((r:any)=>r.requirementId)).toEqual(['current']);expect(atlas.currentRelevance).toEqual({status:'INCOMPLETE',uncertain:1});
  expect(history.requirement.status).toBe('OPEN');expect(history.currentRelevance.disposition).toBe('HISTORICAL');expect(JSON.stringify(f.rows)).toBe(before);
 });
});
