import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsStay,CloudbedsTodaySnapshot} from '@/server/cloudbeds';
const store=vi.hoisted(()=>({rows:new Map<string,Requirement>(),writes:0,events:[] as unknown[]}));
vi.mock('@/server/house-store',()=>({storageMode:()=> 'sqlite',getSharedDocument:()=>{throw Error('No document reads in isolated source timing test')}}));
vi.mock('@/server/binding-store',()=>({getRequirementByKey:async(key:string)=>store.rows.get(key)??null,upsertRequirement:async(row:Requirement)=>{store.writes++;store.rows.set(row.key,structuredClone(row));return row;},appendOperationalEvent:async(event:unknown)=>store.events.push(event)}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:()=>{throw Error('No provider reads')}}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:()=>{throw Error('No ledger reads')},reconcileCloudbedsRoomMoves:()=>{throw Error('No reconciliation')}}));
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {syncCloudbedsHousekeepingCandidates} from '@/server/requirement-engine';
import {activeRequirement} from '@/domain/requirement';
import {apapachoFrontDeskLiveStandards} from '@/config/properties/apapacho-front-desk-live-standards';

function snapshot():CloudbedsTodaySnapshot{
 const stay:CloudbedsStay={reservationID:'SYNTHETIC-DEPARTURE',guestName:'Synthetic fixture',guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:'cb-24-1',roomName:'24 - bed 1',assignedRooms:[{roomID:'cb-24-1',roomName:'24 - bed 1'}],status:'checked_in',checkIn:'2026-11-23',checkOut:'2026-11-25',estimatedArrivalTime:null};
 return{ok:true,source:'cloudbeds',property:{id:'8335835769864192',name:'Apapacho'},date:'2026-11-25',asOf:new Date().toISOString(),counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:121,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[stay],inHouse:[stay],rooms:[],housekeeping:[{roomID:'cb-24-1',roomName:'24 - bed 1',roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:'clean',roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
}
const queue=(source=snapshot(),current=true)=>buildCloudbedsOperationsQueue(source,{sourceConfirmation:{at:source.asOf,current}});
const sync=(q:ReturnType<typeof queue>,tools={})=>syncCloudbedsHousekeepingCandidates({items:q.turnover,workState:{},tools,operatingDate:q.date});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T13:20:00Z'));store.rows.clear();store.writes=0;store.events=[];vi.stubGlobal('fetch',()=>{throw Error('No network or PMS writes')});});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

describe('departure timing through existing canonical candidate synchronization',()=>{
 it('retains planning and occupied holds, then raises the same Requirement at the exact effective deadline',async()=>{
  const source=snapshot(),originalSource=JSON.stringify(source),q=queue(source);expect(q.turnover).toHaveLength(1);
  expect(q.turnover[0]).toMatchObject({kind:'RECONCILE',readinessReason:'DEPARTURE',workReleased:false,departureCheckout:{state:'NOT_DUE'}});
  expect(q.turnover.some(row=>row.kind==='TURNOVER'&&row.workReleased!==false)).toBe(false);
  const [first]=await sync(q);expect(first).toMatchObject({priority:'NORMAL',status:'OPEN',deadline:'2026-11-25T17:00:00.000Z',policy:{source:'SOURCE_TRUTH'}});expect(first.policy.deadlineIssue).toBeUndefined();
  expect(first.observation).toContain('Checkout planned');
  expect(activeRequirement(first)).toBe(true);const id=first.id,createdAt=first.createdAt;
  await sync(q);expect(store.writes).toBe(1);
  vi.setSystemTime(new Date('2026-11-25T17:00:00Z'));const due=queue();const [second]=await sync(due);
  expect(second).toMatchObject({id,createdAt,priority:'HIGH',status:'OPEN',deadline:first.deadline});expect(store.rows.size).toBe(1);expect(store.writes).toBe(2);
  expect(second.observation).toContain('Current occupant state unresolved');
  await sync(due);expect(store.writes).toBe(2);expect(store.events).toHaveLength(2);expect(JSON.stringify(source)).toBe(originalSource);
 });
 it('repairs a legacy immediate-urgency source row during normal sync without archiving, closing or replacing it',async()=>{
  const source=snapshot(),legacy=buildCloudbedsOperationsQueue(source),[before]=await sync(legacy);expect(before.priority).toBe('HIGH');expect(before.policy.deadlineIssue).toBeDefined();
  const [after]=await sync(queue(source));expect(after.id).toBe(before.id);expect(after.createdAt).toBe(before.createdAt);expect(after.status).toBe('OPEN');expect(after.priority).toBe('NORMAL');expect(after.policy.deadlineIssue).toBeUndefined();expect(store.rows.size).toBe(1);
 });
 it.each(['evidence','assignment','started','linked','maintenance','publishedEscalation'] as const)('does not relax existing protected %s work',async kind=>{
  const [old]=await sync(buildCloudbedsOperationsQueue(snapshot()));
  if(kind==='evidence')old.evidenceIds=['synthetic-existing'];if(kind==='assignment')old.assignedPersonId='synthetic-person';if(kind==='started')old.status='IN_PROGRESS';if(kind==='linked')old.relatedRequirementIds=['synthetic-consequence'];if(kind==='maintenance')old.maintenanceId='synthetic-ticket';if(kind==='publishedEscalation')old.policy.escalationPolicy=[{afterMinutes:0,level:'MANAGER',notify:['Management']}];
  store.rows.set(old.key,structuredClone(old));const original=JSON.stringify(old),writes=store.writes;
  const [after]=await sync(queue());expect(JSON.stringify(after)).toBe(original);expect(store.writes).toBe(writes);
 });
 it('keeps unknown freshness, unmapped physical identity and conflicting occupants at existing urgency',async()=>{
  for(const kind of ['stale','unmapped','conflict','missingPhysical','blocked'] as const){store.rows.clear();const source=snapshot();if(kind==='unmapped'){source.departures[0].assignedRooms=[];source.inHouse=[source.departures[0]];}if(kind==='conflict')source.inHouse.push({...source.inHouse[0],reservationID:'ANOTHER-SYNTHETIC'});if(kind==='missingPhysical')source.housekeeping=[];if(kind==='blocked')source.housekeeping[0].roomBlocked=true;
   const q=queue(source,kind!=='stale');expect(q.turnover.find(row=>row.readinessReason==='DEPARTURE')?.departureCheckout).toBeUndefined();const result=await sync(q);expect(result.find(row=>row.sourceRef.startsWith('departure-reconcile-'))?.priority).toBe('HIGH');
  }
 });
 it('raises due planning work without overwriting a later assignment, evidence, linked consequence or human status',async()=>{
  const [old]=await sync(queue());old.assignedPersonId='synthetic-person';old.evidenceIds=['synthetic-evidence'];old.relatedRequirementIds=['synthetic-linked'];old.maintenanceId='synthetic-ticket';old.status='IN_PROGRESS';store.rows.set(old.key,structuredClone(old));
  vi.setSystemTime(new Date('2026-11-25T17:00:00Z'));const [due]=await sync(queue());expect(due).toMatchObject({...old,priority:'HIGH',updatedAt:'2026-11-25T17:00:00.000Z'});expect(due.id).toBe(old.id);expect(store.rows.size).toBe(1);
 });
 it('preserves confirmed extension and approved late-checkout holds without authorizing Cleaning',()=>{
  const source=snapshot();source.inHouse=[{...source.inHouse[0],checkOut:'2026-11-26'}];expect(queue(source).turnover).toHaveLength(0);
  const current=snapshot(),late={reservationID:current.departures[0].reservationID,guestName:'Synthetic fixture',checkoutTime:'13:30',checkoutMinute:810,approvedBy:'Synthetic authorized manager',approvedAt:new Date().toISOString()};
  const held=buildCloudbedsOperationsQueue(current,{sourceConfirmation:{at:current.asOf,current:true},lateCheckoutState:{[late.reservationID]:late}});
  expect(held.turnover).toHaveLength(1);expect(held.turnover[0]).toMatchObject({kind:'TURNOVER',workReleased:false,releaseState:'LATE_CHECKOUT_HOLD'});
 });
 it('does not relax an independent published policy attached to the source',async()=>{
  const template=apapachoFrontDeskLiveStandards.find(row=>row.id==='std-frontdesk-late-checkout')!;
  const standard={...template,id:'synthetic-source-standard',execution:{...template.execution!,trigger:'CLOUDBEDS_TURNOVER' as const,conditions:[]}};
  const [row]=await sync(queue(),{standards:[standard]});expect(row.policy.source).toBe('PUBLISHED_STANDARD');expect(row.priority).toBe('HIGH');
 });
 it('creates no work or mutation from an empty source population',async()=>{
  const source=snapshot();source.departures=[];source.inHouse=[];expect(await sync(queue(source))).toEqual([]);expect(store.writes).toBe(0);expect(store.events).toEqual([]);
 });
});
