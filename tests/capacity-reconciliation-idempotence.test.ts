import {legacyCapacityFixture} from "@/app/api/system/e2e/capacity/legacy-fixture";
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsCapacitySnapshot} from '@/server/cloudbeds-capacity';
import {apapachoCapacityChecklist,apapachoCapacityStandard} from '@/config/properties/apapacho-capacity-standard';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const f=vi.hoisted(()=>({ledger:undefined as unknown,revision:0,requirements:new Map<string,Requirement>(),writes:0,events:[] as unknown[],documentWrites:0,conflicts:0,snapshot:null as unknown as CloudbedsCapacitySnapshot}));
// Persist JSON with a different object-key order, as a JSONB round trip may do.
const persisted=<T,>(value:T):T=>JSON.parse(JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>b.localeCompare(a))):item));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>scope==='tools'?{revision:1,state:{standards:[apapachoCapacityStandard],checklists:[apapachoCapacityChecklist]}}:f.ledger?{revision:f.revision,state:persisted(f.ledger)}:null,
 saveSharedDocument:async(_scope:string,state:unknown,revision:number)=>{if(f.conflicts-->0)return{ok:false};expect(revision).toBe(f.revision);f.documentWrites++;f.ledger=persisted(state);return{ok:true,document:{revision:++f.revision,state:persisted(state)}};},
}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:async()=>[...f.requirements.values()].map(persisted),getRequirementByKey:async(key:string)=>f.requirements.has(key)?persisted(f.requirements.get(key)!):null,upsertRequirement:async(row:Requirement)=>{f.writes++;f.requirements.set(row.key,persisted(row));return persisted(row);},appendOperationalEvent:async(row:unknown)=>{f.events.push(row);}}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:async()=>persisted(f.snapshot)}));
import {getCapacityControlView} from '@/server/capacity-control';
const reconcile=()=>withLiveSourceRefresh('8335835769864192','CLOUDBEDS',()=>getCapacityControlView());
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-06T20:00:00Z'));
 f.ledger=undefined;f.revision=0;f.requirements.clear();f.writes=0;f.events=[];f.documentWrites=0;f.conflicts=0;
 f.snapshot={ok:true,source:'cloudbeds',freshness:'LIVE',status:'LIVE',property:{id:'8335835769864192',name:'Synthetic'},date:'2026-11-06',horizonEnd:'2027-11-06',asOf:'2026-11-06T20:00:00Z',coverage:{physicalCapacity:2,physicalUnitsWithExactCategory:2,unknownPhysicalCategoryUnits:0,reservations:1,exactUnitCountReservations:1,unknownUnitCountReservations:0,unknownReservationCategoryUnits:0,daysScanned:365},counts:{confirmedOverbookings:1,capacityRisks:0,confirmedDates:1,riskDates:0},signals:[{id:'synthetic-capacity',state:'CONFIRMED_OVERBOOKING',scope:'PROPERTY',date:'2026-11-06',capacity:2,demandUnits:3,maxDemandUnits:3,excessUnits:1,propertyCapacity:2,propertyDemandUnits:3,propertyMaxDemandUnits:3,unknownPhysicalCategoryUnits:0,unknownReservationCategoryUnits:0,pressureRoomTypes:[],reservations:[{reservationID:'synthetic-reservation',guestName:'Synthetic only',checkIn:'2026-11-06',checkOut:'2026-11-07',totalUnits:3,maxUnits:3,scopeUnits:3,unknownCategoryUnits:0,unitCountExact:true}],reason:'Synthetic pressure'}],sourceRule:'isolated fixture',mutationBoundary:'No provider writes'};
 const seed=legacyCapacityFixture(f.snapshot.signals[0],f.snapshot.asOf);
 f.ledger={version:1,records:[seed.record]};f.requirements.set(seed.requirement.key,seed.requirement);
});
afterEach(()=>vi.useRealTimers());
describe('capacity reconciliation does not manufacture database work',()=>{
 it('preserves the canonical row, ledger revision and audit history across unchanged reads with reordered JSONB keys',async()=>{
  const first=await reconcile();const before=JSON.stringify(persisted(f.ledger));const row=[...f.requirements.values()][0];
  Object.assign(row,{assignedPersonId:'synthetic-person',evidenceIds:['retained-proof'],relatedRequirementIds:['retained-link']});
  vi.advanceTimersByTime(60_000);const second=await getCapacityControlView();
  expect(f.writes).toBe(0);expect(f.documentWrites).toBe(0);expect(f.events).toHaveLength(0);
  expect(second.controls[0].requirement?.id).toBe(first.controls[0].requirement?.id);expect(second.controls[0].requirement).toEqual(row);expect([...f.requirements.values()][0]).toEqual(row);expect(JSON.stringify(persisted(f.ledger))).toBe(before);
 });
 it('still persists changed capacity/demand and audits a changed Requirement',async()=>{
  await reconcile();vi.advanceTimersByTime(60_000);Object.assign(f.snapshot.signals[0],{demandUnits:4,excessUnits:2});
  const result=await reconcile();expect(result.controls[0].record.requiredResolutionUnits).toBe(2);expect(f.writes).toBe(1);expect(f.documentWrites).toBe(1);expect(f.events).toHaveLength(1);
 });
 it('retains resolution, evidence, attribution and history when the source clears, without inventing verification',async()=>{
  const first=await reconcile();const original=first.controls[0].record;
  vi.advanceTimersByTime(60_000);f.snapshot.signals=[];const cleared=await reconcile();
  expect(cleared.controls[0].record).toMatchObject({id:original.id,cycle:original.cycle,status:'OPEN',sourceActive:false,firstSignal:original.firstSignal,resolutionItems:original.resolutionItems});
  expect(cleared.controls[0].requirement?.status).toBe('OPEN');expect(f.writes).toBe(0);expect(f.documentWrites).toBe(1);
 });
 it('does not rewrite a retained snapshot or confirmed verification after a JSONB round trip',async()=>{
  const first=await reconcile();const ledger=f.ledger as {records:Array<Record<string,unknown>>};
  Object.assign(ledger.records[0],{status:'VERIFIED',verifiedAt:'2026-11-06T20:01:00Z',verifiedBy:'Synthetic verifier',verifiedById:'synthetic-verifier',sourceActive:false});
  f.snapshot={...f.snapshot,freshness:'STALE',signals:[]};await getCapacityControlView();const writes=f.writes,events=f.events.length;
  vi.advanceTimersByTime(60_000);const view=await getCapacityControlView();expect(view.history[0].id).toBe(first.controls[0].record.id);expect(f.writes).toBe(writes);expect(f.events).toHaveLength(events);
 });
 it('fails visibly after revision conflicts without creating a Requirement or audit receipt',async()=>{
  f.snapshot.signals=[];f.conflicts=5;await expect(reconcile()).rejects.toThrow('changed concurrently');expect(f.writes).toBe(0);expect(f.events).toHaveLength(0);
 });
 it('15 ordinary readers never initialize, reconcile or fabricate missing controls',async()=>{
  f.ledger=undefined;f.requirements.clear();const scheduled=await reconcile();expect(scheduled.controls).toEqual([]);expect(scheduled.snapshot.counts.confirmedOverbookings).toBe(1);
  const replies=await Promise.all(Array.from({length:15},()=>getCapacityControlView()));
  expect(replies.every(r=>r.controls.length===0)).toBe(true);expect(f.writes).toBe(0);expect(f.documentWrites).toBe(0);expect(f.events).toEqual([]);
 });
 it('15 readers retain canonical controls, timestamps, evidence and revision without writes',async()=>{
  await reconcile();const before=JSON.stringify(persisted(f.ledger)),writes=f.writes,documents=f.documentWrites,events=f.events.length;
  const replies=await Promise.all(Array.from({length:15},()=>getCapacityControlView()));
  expect(replies.every(r=>r.controls[0].record.id===replies[0].controls[0].record.id)).toBe(true);expect(JSON.stringify(persisted(f.ledger))).toBe(before);expect(f.writes).toBe(writes);expect(f.documentWrites).toBe(documents);expect(f.events).toHaveLength(events);
 });
});
