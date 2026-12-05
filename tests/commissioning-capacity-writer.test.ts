import {legacyCapacityFixture} from "@/app/api/system/e2e/capacity/legacy-fixture";
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsCapacitySnapshot} from '@/server/cloudbeds-capacity';
import {apapachoCapacityChecklist,apapachoCapacityStandard} from '@/config/properties/apapacho-capacity-standard';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const f=vi.hoisted(()=>({ledger:undefined as unknown,revision:0,requirements:new Map<string,Requirement>(),writes:0,events:[] as unknown[],documentWrites:0,conflicts:0,controls:{} as Record<string,any>,snapshot:null as unknown as CloudbedsCapacitySnapshot}));
// Persist JSON with a different object-key order, as a JSONB round trip may do.
const persisted=<T,>(value:T):T=>JSON.parse(JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>b.localeCompare(a))):item));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>scope==='requirement-lifecycle-v1'?{revision:1,state:{controls:f.controls}}:scope==='tools'?{revision:1,state:{standards:[apapachoCapacityStandard],checklists:[apapachoCapacityChecklist]}}:f.ledger?{revision:f.revision,state:persisted(f.ledger)}:null,
 saveSharedDocument:async(_scope:string,state:unknown,revision:number)=>{if(f.conflicts-->0)return{ok:false};expect(revision).toBe(f.revision);f.documentWrites++;f.ledger=persisted(state);return{ok:true,document:{revision:++f.revision,state:persisted(state)}};},
}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:async()=>[...f.requirements.values()].map(persisted),getRequirementByKey:async(key:string)=>f.requirements.has(key)?persisted(f.requirements.get(key)!):null,upsertRequirement:async(row:Requirement)=>{f.writes++;f.requirements.set(row.key,persisted(row));return persisted(row);},appendOperationalEvent:async(row:unknown)=>{f.events.push(row);},appendOperationalEventOnce:async(row:{id:string})=>{if(!f.events.some(event=>(event as {id?:string}).id===row.id))f.events.push(row);}}));
vi.mock('@/server/cloudbeds-capacity',()=>({getCloudbedsCapacitySnapshot:async()=>persisted(f.snapshot)}));
import {submitCapacityResolution,getCapacityControlView} from '@/server/capacity-control';
const reconcile=()=>withLiveSourceRefresh('8335835769864192','CLOUDBEDS',()=>getCapacityControlView());
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-06T20:00:00Z'));
 f.controls={};f.ledger=undefined;f.revision=0;f.requirements.clear();f.writes=0;f.events=[];f.documentWrites=0;f.conflicts=0;
 f.snapshot={ok:true,source:'cloudbeds',freshness:'LIVE',status:'LIVE',property:{id:'8335835769864192',name:'Synthetic'},date:'2026-11-06',horizonEnd:'2027-11-06',asOf:'2026-11-06T20:00:00Z',coverage:{physicalCapacity:2,physicalUnitsWithExactCategory:2,unknownPhysicalCategoryUnits:0,reservations:1,exactUnitCountReservations:1,unknownUnitCountReservations:0,unknownReservationCategoryUnits:0,daysScanned:365},counts:{confirmedOverbookings:1,capacityRisks:0,confirmedDates:1,riskDates:0},signals:[{id:'synthetic-capacity',state:'CONFIRMED_OVERBOOKING',scope:'PROPERTY',date:'2026-11-06',capacity:2,demandUnits:3,maxDemandUnits:3,excessUnits:1,propertyCapacity:2,propertyDemandUnits:3,propertyMaxDemandUnits:3,unknownPhysicalCategoryUnits:0,unknownReservationCategoryUnits:0,pressureRoomTypes:[],reservations:[{reservationID:'synthetic-reservation',guestName:'Synthetic only',checkIn:'2026-11-06',checkOut:'2026-11-07',totalUnits:3,maxUnits:3,scopeUnits:3,unknownCategoryUnits:0,unitCountExact:true}],reason:'Synthetic pressure'}],sourceRule:'isolated fixture',mutationBoundary:'No provider writes'};
 const seed=legacyCapacityFixture(f.snapshot.signals[0],f.snapshot.asOf);
 f.ledger={version:1,records:[seed.record]};f.requirements.set(seed.requirement.key,seed.requirement);
});
afterEach(()=>vi.useRealTimers());

async function retired(){const first=await reconcile();f.snapshot.signals=[];await reconcile();const record=first.controls[0].record,row=first.controls[0].requirement!;const history={kind:'COMMISSIONING_HISTORY',propertyId:'8335835769864192',controlId:record.id,sourceRef:record.requirementSourceRef,serviceDate:record.latestSignal.date,cutoffDay:'2026-11-07',requestId:'synthetic-receipt',recordedAt:'2026-11-07T20:00:00Z'};f.controls[row.id]={requirementId:row.id,statusOverride:'CANCELLED',dependencyIds:[],updatedAt:history.recordedAt,cancellation:{reason:'Commissioning history',evidence:'Past untouched source',cancelledAt:history.recordedAt,cancelledBy:'Synthetic Owner'},commissioningHistory:history};return{record,row};}
describe('capacity commissioning writer and reader continuity',()=>{
it('retains backing and original ledger without recreating retired work on repeated scheduled writes or independent reader refreshes',async()=>{const {record,row}=await retired(),before=JSON.stringify(f.ledger),writes=f.writes,events=f.events.length;for(let i=0;i<3;i++){const view=await reconcile();expect(view.controls).toHaveLength(0);expect(view.commissioningHistory).toHaveLength(1);expect(view.history).toHaveLength(0);}const read=await getCapacityControlView();expect(read.commissioningHistory[0].id).toBe(record.id);expect(JSON.stringify(f.ledger)).toBe(before);expect(f.writes).toBe(writes);expect(f.events).toHaveLength(events);expect(f.requirements.get(row.key)?.id).toBe(row.id);expect(f.requirements.get(row.key)?.status).toBe('OPEN');});
it('retains the retired original when the raw conflict returns',async()=>{const {record}=await retired();f.snapshot.signals=[{...record.latestSignal,state:'CONFIRMED_OVERBOOKING',id:record.signalId} as any];const view=await reconcile();expect(view.controls).toHaveLength(0);expect(view.snapshot.signals).toHaveLength(1);expect(view.commissioningHistory).toHaveLength(1);expect((f.ledger as any).records[0]).toMatchObject({id:record.id,sourceActive:false,status:'OPEN'});});
it('blocks a direct normal resolution against commissioning history without writes or fabricated outcomes',async()=>{const {record}=await retired(),before=JSON.stringify(f.ledger),writes=f.writes;await expect(submitCapacityResolution(record.id,[{reservationID:'synthetic-reservation',units:1,outcome:'OTHER_CONFIRMED',note:'Should not be applied'}],{id:'synthetic-owner',name:'Synthetic Owner'})).rejects.toThrow(/commissioning history/);expect(JSON.stringify(f.ledger)).toBe(before);expect(f.writes).toBe(writes);});
it('preserves the existing explicit reopen authority and keeps malformed retirement evidence unavailable',async()=>{const {row}=await retired();f.controls[row.id].commissioningHistory.recordedAt='bad';await expect(getCapacityControlView()).rejects.toThrow(/unavailable/);f.controls[row.id].statusOverride='OPEN';const view=await getCapacityControlView();expect(view.controls).toHaveLength(1);expect(view.commissioningHistory).toHaveLength(0);});
});

it('a retried capacity resolution preserves a later correction and commits its audit only once',async()=>{
 const {record}=(await reconcile()).controls[0];
 const actor={id:'synthetic-owner',name:'Synthetic Owner'};
 const original=[{reservationID:'synthetic-reservation',units:1,outcome:'OTHER_CONFIRMED' as const,note:'Synthetic first result'}];
 const corrected=[{...original[0],note:'Synthetic updated result'}];
 const id=crypto.randomUUID();
 await submitCapacityResolution(record.id,original,actor,id);
 await submitCapacityResolution(record.id,corrected,actor,crypto.randomUUID());
 const before=f.documentWrites,events=f.events.length;
 const replay=await submitCapacityResolution(record.id,original,actor,id);
 expect(replay.record.resolutionItems).toEqual(corrected);
 expect(replay.record).not.toHaveProperty('resolutionReceipts');
 expect(f.documentWrites).toBe(before);expect(f.events).toHaveLength(events);
 await expect(submitCapacityResolution(record.id,corrected,actor,id)).rejects.toThrow('different outcomes');
});
