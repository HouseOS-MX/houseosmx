import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsStay,CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import type {ToolsState} from '@/domain/tools';
const store=vi.hoisted(()=>({rows:new Map<string,Requirement>(),writes:0,events:[] as unknown[],controlReads:0,controlReadFailure:false,controlDocumentAvailable:true,controlDocumentMalformed:false,controlDocument:{scope:'requirement-lifecycle-v1',revision:0,state:{controls:{} as Record<string,RequirementLifecycleControl>},updatedAt:'2026-11-25T13:20:00Z',updatedBy:'Synthetic lifecycle fixture'}}));
vi.mock('@/server/house-store',()=>({storageMode:()=> 'sqlite',getSharedDocument:async(scope:string)=>{if(scope!=='requirement-lifecycle-v1')throw Error('No unrelated document reads');store.controlReads++;if(store.controlReadFailure)throw Error('Synthetic lifecycle read unavailable');if(!store.controlDocumentAvailable)return null;if(store.controlDocumentMalformed)return{...structuredClone(store.controlDocument),state:{controls:null}};return structuredClone(store.controlDocument);},saveSharedDocument:async(scope:string,state:typeof store.controlDocument.state,revision:number,updatedBy:string)=>{if(scope!=='requirement-lifecycle-v1')throw Error('No unrelated saves');if(revision!==store.controlDocument.revision)return{ok:false};store.controlDocument={scope,revision:revision+1,state:structuredClone(state),updatedAt:new Date().toISOString(),updatedBy};return{ok:true,document:structuredClone(store.controlDocument)};}}));
vi.mock('@/server/binding-store',()=>({getRequirementById:async(id:string)=>[...store.rows.values()].find(row=>row.id===id)??null,getRequirementByKey:async(key:string)=>store.rows.get(key)??null,upsertRequirement:async(row:Requirement)=>{store.writes++;store.rows.set(row.key,structuredClone(row));return row;},appendOperationalEvent:async(event:unknown)=>store.events.push(event)}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:()=>{throw Error('No provider reads')}}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:()=>{throw Error('No ledger reads')},reconcileCloudbedsRoomMoves:()=>{throw Error('No reconciliation')}}));
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {cloudbedsCandidates,assignFromPublishedRoster,syncCloudbedsHousekeepingCandidates} from '@/server/requirement-engine';
import {activeRequirement} from '@/domain/requirement';
import {apapachoFrontDeskLiveStandards} from '@/config/properties/apapacho-front-desk-live-standards';
import {applyRequirementLifecycleAction} from '@/server/requirement-lifecycle-service';
import {getRequirementDetail} from '@/server/requirement-engine';

function snapshot():CloudbedsTodaySnapshot{
 const stay:CloudbedsStay={reservationID:'SYNTHETIC-DEPARTURE',guestName:'Synthetic fixture',guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:'cb-24-1',roomName:'24 - bed 1',assignedRooms:[{roomID:'cb-24-1',roomName:'24 - bed 1'}],status:'checked_in',checkIn:'2026-11-23',checkOut:'2026-11-25',estimatedArrivalTime:null};
 return{ok:true,source:'cloudbeds',property:{id:'8335835769864192',name:'Apapacho'},date:'2026-11-25',asOf:new Date().toISOString(),counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:121,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[stay],inHouse:[stay],rooms:[],housekeeping:[{roomID:'cb-24-1',roomName:'24 - bed 1',roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:'clean',roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
}
const queue=(source=snapshot(),current=true)=>buildCloudbedsOperationsQueue(source,{sourceConfirmation:{at:source.asOf,current}});
const sync=(q:ReturnType<typeof queue>,tools:Partial<ToolsState>={})=>syncCloudbedsHousekeepingCandidates({items:q.turnover,workState:{},tools,operatingDate:q.date});
function seedLegacy(q:ReturnType<typeof queue>,tools:Partial<ToolsState>={}){
 const rows=q.turnover.flatMap(item=>cloudbedsCandidates(item,{status:'OPEN',evidence:[]},tools,false)).map(row=>assignFromPublishedRoster(row,tools,q.date));
 for(const row of rows)store.rows.set(row.key,structuredClone(row));
 return rows;
}
const rosterTools=():Partial<ToolsState>=>({scheduleAssignments:[{id:'synthetic-published-shift',date:'2026-11-25',function:'Front Desk',position:'Front Desk',person:'Synthetic roster person',personId:'synthetic-roster-person',start:'07:00',end:'15:00',location:'Front Desk',status:'PUBLISHED'}]});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T13:20:00Z'));store.rows.clear();store.writes=0;store.events=[];store.controlReads=0;store.controlReadFailure=false;store.controlDocumentAvailable=true;store.controlDocumentMalformed=false;store.controlDocument={scope:'requirement-lifecycle-v1',revision:0,state:{controls:{}},updatedAt:'2026-11-25T13:20:00Z',updatedBy:'Synthetic lifecycle fixture'};vi.stubGlobal('fetch',()=>{throw Error('No network or PMS writes')});});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

describe('departure timing through existing canonical candidate synchronization',()=>{
 it('reports the source departure on repeat sync without creating a requirement or task',async()=>{
  const q=queue();expect(q.turnover).toHaveLength(1);expect(await sync(q)).toEqual([]);expect(await sync(q)).toEqual([]);
  expect(store.rows.size).toBe(0);expect(store.events).toEqual([]);expect(store.writes).toBe(0);
 });
 it('retains planning and occupied holds, then raises the same Requirement at the exact effective deadline',async()=>{
  const source=snapshot(),originalSource=JSON.stringify(source),q=queue(source);expect(q.turnover).toHaveLength(1);
  expect(q.turnover[0]).toMatchObject({kind:'RECONCILE',readinessReason:'DEPARTURE',workReleased:false,departureCheckout:{state:'NOT_DUE'}});
  expect(q.turnover.some(row=>row.kind==='TURNOVER'&&row.workReleased!==false)).toBe(false);
  seedLegacy(q);const [first]=await sync(q);expect(first).toMatchObject({priority:'NORMAL',status:'OPEN',deadline:'2026-11-25T17:00:00.000Z',policy:{source:'SOURCE_TRUTH'}});expect(first.policy.deadlineIssue).toBeUndefined();
  expect(first.observation).toContain('Checkout planned');
  expect(activeRequirement(first)).toBe(true);const id=first.id,createdAt=first.createdAt;
  await sync(q);expect(store.writes).toBe(0);
  vi.setSystemTime(new Date('2026-11-25T17:00:00Z'));const due=queue();const [second]=await sync(due);
  expect(second).toMatchObject({id,createdAt,priority:'HIGH',status:'OPEN',deadline:first.deadline});expect(store.rows.size).toBe(1);expect(store.writes).toBe(1);
  expect(second.observation).toContain('Current occupant state unresolved');
  await sync(due);expect(store.writes).toBe(1);expect(store.events).toHaveLength(1);expect(JSON.stringify(source)).toBe(originalSource);
 });
 it('repairs a legacy immediate-urgency source row during normal sync without archiving, closing or replacing it',async()=>{
  const source=snapshot(),legacy=buildCloudbedsOperationsQueue(source),[before]=seedLegacy(legacy);expect(before.priority).toBe('HIGH');expect(before.policy.deadlineIssue).toBeDefined();
  const [after]=await sync(queue(source));expect(after.id).toBe(before.id);expect(after.createdAt).toBe(before.createdAt);expect(after.status).toBe('OPEN');expect(after.priority).toBe('NORMAL');expect(after.policy.deadlineIssue).toBeUndefined();expect(store.rows.size).toBe(1);
 });
 it.each(['evidence','assignment','started','linked','maintenance','publishedEscalation'] as const)('does not relax existing protected %s work',async kind=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));
  if(kind==='evidence')old.evidenceIds=['synthetic-existing'];if(kind==='assignment')old.assignedPersonId='synthetic-person';if(kind==='started')old.status='IN_PROGRESS';if(kind==='linked')old.relatedRequirementIds=['synthetic-consequence'];if(kind==='maintenance')old.maintenanceId='synthetic-ticket';if(kind==='publishedEscalation')old.policy.escalationPolicy=[{afterMinutes:0,level:'MANAGER',notify:['Management']}];
  store.rows.set(old.key,structuredClone(old));const original=JSON.stringify(old),writes=store.writes;
  const [after]=await sync(queue());expect(JSON.stringify(after)).toBe(original);expect(store.writes).toBe(writes);
 });
 it('keeps unknown freshness, unmapped physical identity and conflicting occupants at existing urgency',async()=>{
  for(const kind of ['stale','unmapped','conflict','missingPhysical','blocked'] as const){store.rows.clear();const source=snapshot();if(kind==='unmapped'){source.departures[0].assignedRooms=[];source.inHouse=[source.departures[0]];}if(kind==='conflict')source.inHouse.push({...source.inHouse[0],reservationID:'ANOTHER-SYNTHETIC'});if(kind==='missingPhysical')source.housekeeping=[];if(kind==='blocked')source.housekeeping[0].roomBlocked=true;
   const q=queue(source,kind!=='stale');expect(q.turnover.find(row=>row.readinessReason==='DEPARTURE')?.departureCheckout).toBeUndefined();seedLegacy(q);const result=await sync(q);expect(result.find(row=>row.sourceRef.startsWith('departure-reconcile-'))?.priority).toBe('HIGH');
  }
 });
 it('raises due planning work without overwriting a later assignment, evidence, linked consequence or human status',async()=>{
  const [old]=seedLegacy(queue());old.assignedPersonId='synthetic-person';old.evidenceIds=['synthetic-evidence'];old.relatedRequirementIds=['synthetic-linked'];old.maintenanceId='synthetic-ticket';old.status='IN_PROGRESS';store.rows.set(old.key,structuredClone(old));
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
  seedLegacy(queue(),{standards:[standard]});const [row]=await sync(queue(),{standards:[standard]});expect(row.policy.source).toBe('PUBLISHED_STANDARD');expect(row.priority).toBe('HIGH');
 });
 it('creates no work or mutation from an empty source population',async()=>{
  const source=snapshot();source.departures=[];source.inHouse=[];expect(await sync(queue(source))).toEqual([]);expect(store.writes).toBe(0);expect(store.events).toEqual([]);
 });
 it('preserves actual START_ACTION when the canonical raw Requirement still looks unstarted',async()=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));const original=JSON.stringify(old);
  const started=await applyRequirementLifecycleAction(old.id,{type:'START_ACTION',action:'Called the guest to coordinate the confirmed departure'},{id:'synthetic-lead',name:'Synthetic Front Desk lead'});
  expect(started.control.firstActionAt).toBeDefined();expect(store.rows.get(old.key)?.status).toBe('OPEN');expect(store.rows.get(old.key)?.assignedPersonId).toBeUndefined();
  const controls=JSON.stringify(store.controlDocument),writes=store.writes,events=store.events.length,reads=store.controlReads;
  const [after]=await sync(queue());expect(JSON.stringify(after)).toBe(original);expect(store.writes).toBe(writes);expect(store.events).toHaveLength(events);expect(JSON.stringify(store.controlDocument)).toBe(controls);expect(store.controlReads-reads).toBe(1);
 });
 it.each(['OPEN','ASSIGNED'] as const)('does not let roster auto-assignment bypass a real START_ACTION on raw %s work',async status=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));old.status=status;if(status==='ASSIGNED')old.assignedPersonId='synthetic-original-person';store.rows.set(old.key,structuredClone(old));
  await applyRequirementLifecycleAction(old.id,{type:'START_ACTION',action:'Confirmed the physical departure coordination with the guest'},{id:'synthetic-lead',name:'Synthetic lead'});
  const original=JSON.stringify(old),controls=JSON.stringify(store.controlDocument),writes=store.writes,events=store.events.length;
  const [after]=await sync(queue(),rosterTools());expect(JSON.stringify(after)).toBe(original);expect(store.writes).toBe(writes);expect(store.events).toHaveLength(events);expect(JSON.stringify(store.controlDocument)).toBe(controls);expect(after.assignedPersonId).toBe(old.assignedPersonId);
 });
 it('still assigns a saved unstarted planned checkout through the existing published roster',async()=>{
  seedLegacy(queue());const [planned]=await sync(queue(),rosterTools());expect(planned).toMatchObject({priority:'NORMAL',status:'ASSIGNED',assignedPersonId:'synthetic-roster-person',deadline:'2026-11-25T17:00:00.000Z'});
  vi.setSystemTime(new Date('2026-11-25T17:00:00Z'));const [due]=await sync(queue(),rosterTools());expect(due).toMatchObject({id:planned.id,priority:'HIGH',status:'ASSIGNED',assignedPersonId:planned.assignedPersonId,deadline:planned.deadline});
 });
 it('preserves actual accepted-transfer authority even though assignment is absent from the raw Requirement',async()=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));const actor={id:'synthetic-lead',name:'Synthetic lead'};
  await applyRequirementLifecycleAction(old.id,{type:'REASSIGN',nextPersonId:'synthetic-receiver',reason:'Confirmed incoming Front Desk coverage'},actor);
  await applyRequirementLifecycleAction(old.id,{type:'ACCEPT_TRANSFER'},{id:'synthetic-receiver',name:'Synthetic receiver'});
  expect(store.rows.get(old.key)?.assignedPersonId).toBeUndefined();const original=JSON.stringify(old),controls=JSON.stringify(store.controlDocument),events=store.events.length,writes=store.writes;
  const [after]=await sync(queue(),rosterTools());expect(JSON.stringify(after)).toBe(original);expect(store.writes).toBe(writes);expect(store.events).toHaveLength(events);expect(JSON.stringify(store.controlDocument)).toBe(controls);
  expect((await getRequirementDetail(old.id,{currentDemand:false}))?.assignedPersonId).toBe('synthetic-receiver');
 });
 it('respects a real controlled future deadline and later raises only priority at that effective deadline',async()=>{
  const [old]=seedLegacy(queue(),rosterTools());await applyRequirementLifecycleAction(old.id,{type:'EXTEND_DEADLINE',deadline:'2026-11-25T18:00:00.000Z',reason:'Approved temporary operating constraint'},{id:'synthetic-manager',name:'Synthetic manager'});
  const controls=JSON.stringify(store.controlDocument),original=JSON.stringify(old),events=store.events.length,writes=store.writes;
  vi.setSystemTime(new Date('2026-11-25T17:00:00Z'));const [notDue]=await sync(queue(),rosterTools());expect(JSON.stringify(notDue)).toBe(original);expect(store.writes).toBe(writes);
  expect((await getRequirementDetail(old.id,{currentDemand:false}))?.deadline).toBe('2026-11-25T18:00:00.000Z');
  vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));const [due]=await sync(queue(),rosterTools());expect(due).toMatchObject({...old,priority:'HIGH',updatedAt:'2026-11-25T18:00:00.000Z'});
  expect(JSON.stringify(store.controlDocument)).toBe(controls);expect(store.events).toHaveLength(events+1);expect((await getRequirementDetail(old.id,{currentDemand:false}))?.deadline).toBe('2026-11-25T18:00:00.000Z');
 });
 it('fails closed before timing writes if the canonical lifecycle batch cannot load',async()=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));const original=JSON.stringify(old),writes=store.writes,events=store.events.length;store.controlReadFailure=true;
  await expect(sync(queue())).rejects.toThrow('Synthetic lifecycle read unavailable');expect(JSON.stringify(store.rows.get(old.key))).toBe(original);expect(store.writes).toBe(writes);expect(store.events).toHaveLength(events);
 });
 it.each(['missing','malformed'])('does not mistake a %s canonical control document for an empty register',async kind=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));const original=JSON.stringify(old),writes=store.writes;
  if(kind==='missing')store.controlDocumentAvailable=false;else store.controlDocumentMalformed=true;
  await expect(sync(queue())).rejects.toThrow('Canonical Requirement lifecycle controls are unavailable.');expect(JSON.stringify(store.rows.get(old.key))).toBe(original);expect(store.writes).toBe(writes);
 });
 it.each([null,false])('fails closed for an explicitly malformed keyed lifecycle control %j',async malformed=>{
  const [old]=seedLegacy(buildCloudbedsOperationsQueue(snapshot()));store.controlDocument.state.controls[old.id]=malformed as unknown as RequirementLifecycleControl;
  const original=JSON.stringify(old),controls=JSON.stringify(store.controlDocument),writes=store.writes,events=store.events.length;
  await expect(sync(queue())).rejects.toThrow('Canonical departure lifecycle control is unavailable.');expect(JSON.stringify(store.rows.get(old.key))).toBe(original);expect(JSON.stringify(store.controlDocument)).toBe(controls);expect(store.writes).toBe(writes);expect(store.events).toHaveLength(events);
 });
});
