import {awaitingBedInspections} from '@/domain/inspection-day-summary';
import {cloudbedsActivity} from '@/domain/cloudbeds-activity';
import {reconcileCloudbedsTodaySnapshot} from '@/server/cloudbeds-departures';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {trainingContextForQueue} from '@/domain/turnover-training';
import {describe,it,expect} from 'vitest';
import {buildHouseInventoryMap,inventoryMapCurrent,type MapInspectionProof} from '@/domain/house-inventory-map';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import type {CloudbedsTodaySnapshot,CloudbedsStay} from '@/server/cloudbeds';
import type {CloudbedsWorkItem,CloudbedsWorkState} from '@/domain/cloudbeds-work';
const date='2026-12-03',now=Date.parse(date+'T17:21:00Z'),unitId='45588218425473-0',workId='turnover-'+date+'-'+unitId;
const stay=(id:string,status:string,unit=unitId):CloudbedsStay=>({reservationID:id,status,guestName:'Synthetic guest',guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:unit,roomName:'2 - bed 1',assignedRooms:[{roomID:unit,roomName:'2 - bed 1'}],checkIn:status==='checked_out'?'2026-12-01':date,checkOut:status==='checked_out'?date:'2026-12-04',estimatedArrivalTime:null});
function fixture(){const today={ok:true,source:'SYNTHETIC_PREVIEW',property:{id:'8335835769864192',name:'Synthetic'},date,asOf:date+'T17:20:00Z',counts:{housekeepingAvailable:true},activity:{pendingArrivalUnits:0,arrivalUnits:0,diagnostics:{arrivals:{state:'COMPLETE',unassignedUnits:0}}},arrivals:[],departures:[stay('old-stay','checked_out')],inHouse:[],rooms:[],housekeeping:[{roomID:unitId,roomName:'2 - bed 1',roomOccupied:false,occupancyState:'VACANT',roomBlocked:false,roomCondition:'clean'}]} as unknown as CloudbedsTodaySnapshot;
 const item={id:workId,kind:'TURNOVER',readinessReason:'DEPARTURE',reservationID:'old-stay',roomID:unitId,roomName:'2 - bed 1',workReleased:true,roomOccupied:false,roomBlocked:false} as CloudbedsWorkItem;
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id),'Synthetic inspector',date+'T16:50:00Z');
 const work:Record<string,CloudbedsWorkState>={[workId]:{status:'VERIFIED',evidence:[],acceptance}};
 const proof:MapInspectionProof={propertyId:today.property.id,workId,unitId,reservationId:'old-stay',sourceRef:workId,requirementId:'synthetic-requirement',verifiedAt:acceptance.verifiedAt,roomMoveId:null};
 return{today,confirmedAt:today.asOf,current:true,workCurrent:true,holds:new Set<string>(),holdsKnown:true,roomHolds:new Set<string>(),turnover:[item],work,requirementIds:new Map([[workId,'synthetic-requirement']]),unconfirmed:new Set<string>(),proofs:[proof],now};}
it('shows cleaning for an overnight checkout and requires exact inspection proof before an arrival is ready',()=>{
 const f=fixture();
 f.today.asOf=f.confirmedAt=date+'T09:10:00Z';f.now=Date.parse(f.today.asOf);
 f.today.activity={...f.today.activity!,pendingArrivalUnitIds:[],pendingArrivalUnits:0,lateArrivalUnitIds:[unitId],inHouseUnits:0,inHouseUnitIds:[]};
 f.work[workId]={status:'OPEN',evidence:[]};
 expect(first(f).state).toBe('CLEANING');
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id),'Synthetic inspector',date+'T09:00:00Z');
 f.work[workId]={status:'VERIFIED',evidence:[],acceptance};
 expect(first(f).state).toBe('ASSIGNED');
 f.proofs[0].verifiedAt=acceptance.verifiedAt;
 expect(first(f).state).toBe('INCOMING');
 f.holds.add(unitId);
 expect(first(f).state).toBe('BLOCKED');
});
const first=(f:ReturnType<typeof fixture>)=>buildHouseInventoryMap(f).rooms.find(r=>r.roomId==='room-2')!.units[0];
const segment=(key:string,roomID:string|null,roomCheckIn=date)=>({reservationRoomID:key,roomID,roomCheckIn,roomCheckOut:'2026-12-05',roomStatus:'not_checked_in',adults:1,children:0});
const arrivalGroup=(...rooms:ReturnType<typeof segment>[])=>({reservationID:'mixed',status:'confirmed',rooms});
it('retains the inspected bed and every arrival when one of 19 pending segments is unassigned',()=>{
 const f=fixture();
 const rooms=Array.from({length:18},(_,i)=>segment(String(i),'another-'+i));
 const project=()=>cloudbedsActivity(date,[arrivalGroup(...rooms,segment('unplaced',null))],[],[],[]);
 f.today.activity=project();
 expect(f.today.activity).toMatchObject({pendingArrivalUnits:19,pendingArrivalGuests:19,unassignedPendingArrivalUnits:1});
 expect(first(f)).toMatchObject({state:'VACANT',pendingArrivalCount:0,inspectedToday:true});
 rooms[0].roomID=unitId;
 f.today.activity=project();
 expect(first(f)).toMatchObject({state:'INCOMING',pendingArrivalCount:1});
 rooms[1].roomID=unitId;
 f.today.activity=project();
 expect(first(f).state).toBe('UNKNOWN');
 f.today.activity=cloudbedsActivity(date,[arrivalGroup(segment('only',null))],[],[],[]);
 expect(first(f).state).toBe('VACANT');
 f.today.housekeeping[0].roomBlocked=true;
 expect(first(f).state).toBe('BLOCKED');
 f.today.housekeeping[0].roomBlocked=false;
 f.holds.add(unitId);
 expect(first(f).state).toBe('BLOCKED');
 f.holds.clear();
 f.proofs=[];
 expect(first(f).state).toBe('UNKNOWN');
});
it('does not drop a late assignment when a second late arrival is unassigned',()=>{
 const f=fixture();
 f.today.activity=cloudbedsActivity(date,[],[],[],[arrivalGroup(segment('late',unitId,'2026-12-02'),segment('other',null,'2026-12-02'))]);
 expect(first(f).state).toBe('INCOMING');
 f.today.activity=cloudbedsActivity(date,[],[],[],[arrivalGroup(segment('late',null,'2026-12-02')),{status:'confirmed',reservationID:'missing-rooms'}]);
 expect(first(f).state).toBe('UNKNOWN');
});
it('does not manufacture coverage from missing, conflicting or truncated segments',()=>{
 const f=fixture();
 const group=arrivalGroup(segment('placed',unitId),segment('not-placed',null));
 const complete=cloudbedsActivity(date,[group],[],[],[]);
 for(const partial of [
  {...complete,pendingArrivalUnitIds:null},
  {...complete,pendingArrivalUnitIds:[]},
  {...complete,unassignedPendingArrivalUnits:undefined},
  {...complete,unassignedPendingArrivalUnits:2,pendingArrivalUnitIds:[]},
  cloudbedsActivity(date,[group,{}],[],[],[]),
  cloudbedsActivity(date,[group,arrivalGroup(segment('placed','conflict'))],[],[],[]),
  cloudbedsActivity(date,[arrivalGroup(segment('bad',' '))],[],[],[]),
  cloudbedsActivity(date,[arrivalGroup({...segment('bad',null),roomCheckOut:date})],[],[],[])
 ]){
  f.today.activity=partial;
  expect(first(f).state).toBe('UNKNOWN');
 }
});
it('keeps released work visible during linkage recovery without declaring readiness',()=>{
 const f=fixture(),project=()=>buildHouseInventoryMap({...f,governanceIssues:new Set([workId])}).rooms[1].units[0];
 expect(project().state).toBe('UNKNOWN');
 f.work[workId]={status:'SUBMITTED',evidence:[]};
 expect(project().state).toBe('INSPECTION');
 f.today.housekeeping[0].doNotDisturb=true;
 expect(project().state).toBe('INSPECTION');
 expect(project().entryHold).toBeUndefined();
 expect(f.today.housekeeping[0].doNotDisturb).toBe(true);
 f.today.housekeeping[0].refusedService=true;
 expect(project()).toMatchObject({state:'UNKNOWN',entryHold:'Service refused'});
});
describe('common inventory exact-unit evidence',()=>{
 it('releases the old bed in a split reservation and retains the actual occupied bed across snapshot reconciliation',()=>{
  const f=fixture(),other='destination-bed';
  const segment=(roomID:string,roomStatus:string)=>({reservationRoomID:roomID,roomID,roomStatus,roomCheckIn:'2026-12-01',roomCheckOut:'2026-12-06',adults:1,children:0});
  const booking={reservationID:'moved',status:'checked_in',rooms:[segment(unitId,'checked_out'),segment(other,'in_house')]};
  const incoming={reservationID:'arrival',status:'confirmed',rooms:[{...segment(unitId,'not_checked_in'),roomCheckIn:date}]};
  f.today.inHouse=[{...stay('moved','checked_in'),assignedRooms:[{roomID:unitId,roomName:'2 - bed 1'},{roomID:other,roomName:'2 - bed 2'}]}];
  f.today.housekeeping[0].occupancyState=undefined;
  f.today.housekeeping.push({...f.today.housekeeping[0],roomID:other,roomName:'2 - bed 2',roomOccupied:true});
  f.today.activity=cloudbedsActivity(date,[incoming],[],[booking],[]);
  f.today=reconcileCloudbedsTodaySnapshot(reconcileCloudbedsTodaySnapshot(f.today));
  f.proofs=[];f.turnover=[];
  const units=buildHouseInventoryMap(f).rooms.find(r=>r.roomId==='room-2')!.units;
  expect(units.map(u=>u.state)).toEqual(['ASSIGNED','OCCUPIED']);
  f.today.activity!.inHouseUnitIds=null;
  expect(first(f).state).toBe('UNKNOWN');
 });
 it('keeps late confirmed segments assigned until check-in, checkout, expiry, cancellation or reassignment',()=>{
  const f=fixture(),room={reservationRoomID:'r',roomID:unitId,roomCheckIn:'2026-12-01',roomCheckOut:'2026-12-06',roomStatus:'not_checked_in',adults:1,children:0};
  const booking={reservationID:'late',status:'confirmed',rooms:[room]};
  const project=()=>{f.today.activity=cloudbedsActivity(date,[],[],[],[booking]);return first(f)};
  expect(project().state).toBe('INCOMING');
  expect(f.today.activity?.pendingArrivalUnits).toBe(0);
  f.proofs=[];expect(project().state).toBe('ASSIGNED');
  for(const status of ['cancelled','no_show','checked_out']){booking.status=status;expect(project().state).toBe('UNKNOWN')}
  booking.status='confirmed';room.roomCheckOut=date;expect(project().state).toBe('UNKNOWN');
  room.roomCheckOut='2026-12-06';room.roomID='other';expect(project().state).toBe('UNKNOWN');
  room.roomID=unitId;room.roomStatus='checked_out';expect(project().state).toBe('UNKNOWN');
 });
 it('does not offer an inspected vacancy when late assignment coverage is missing or competing',()=>{
  const f=fixture();
  Object.assign(f.today.activity!,{inHouseUnits:0,inHouseUnitIds:[],pendingArrivalUnits:0,pendingArrivalUnitIds:[],lateArrivalUnitIds:null});
  expect(first(f).state).toBe('UNKNOWN');
  f.today.activity!.lateArrivalUnitIds=[unitId,unitId];expect(first(f).state).toBe('UNKNOWN');
  f.today.activity!.lateArrivalUnitIds=[];expect(first(f).state).toBe('VACANT');
 });
 it('resolves overlapping reservation room lists only with one current segment on that bed',()=>{
  const f=fixture();
  Object.assign(f.today.housekeeping[0],{occupancyState:'INCOMPLETE',occupancyBasis:'CONTRADICTORY',roomOccupied:true});
  const segment=(roomID:string,roomStatus:string)=>({reservationRoomID:roomID,roomID,roomCheckIn:date,roomCheckOut:'2026-12-05',roomStatus,adults:1,children:0});
  const bookings=[{reservationID:'one',status:'checked_in',rooms:[segment(unitId,'in_house')]},
   {reservationID:'two',status:'checked_in',rooms:[segment(unitId,'checked_out'),segment('other','in_house')]}];
  const project=()=>{f.today.activity=cloudbedsActivity(date,[],[],bookings);return first(f).state};
  expect(first(f).state).toBe('UNKNOWN');
  expect(project()).toBe('OCCUPIED');
  f.holds.add(unitId);expect(project()).toBe('BLOCKED');f.holds.clear();
  bookings[1].rooms[0].roomStatus='in_house';expect(project()).toBe('UNKNOWN');
  bookings[1].rooms[0].roomID='';expect(project()).toBe('UNKNOWN');
  bookings[0].rooms[0].roomStatus='checked_out';bookings[1].rooms[0].roomStatus='checked_out';expect(project()).toBe('UNKNOWN');
 });
 it('shows an incoming bed despite an overlapping stay list or missing turnover, without inventing inspection',()=>{
  const f=fixture();
  const activity=f.today.activity!;
  Object.assign(activity,{pendingArrivalUnits:1,pendingArrivalUnitIds:[unitId],inHouseUnits:0,inHouseUnitIds:[]});
  f.work={};f.proofs=[];f.turnover=[];
  Object.assign(f.today.housekeeping[0],{roomCondition:'dirty',occupancyState:'INCOMPLETE',occupancyBasis:'CONTRADICTORY'});
  f.today.inHouse=[stay('earlier','checked_in'),stay('incoming','checked_in')];
  expect(first(f)).toMatchObject({state:'ASSIGNED',inspectedToday:false,occupancy:'INCOMPLETE'});
  f.today.housekeeping[0].occupancyState='VACANT';f.today.inHouse=[];
  expect(first(f)).toMatchObject({state:'ASSIGNED',inspectedToday:false,occupancy:'VACANT'});
  activity.pendingArrivalUnitIds=['different-bed'];expect(first(f).state).toBe('UNKNOWN');
  activity.pendingArrivalUnitIds=[unitId,unitId];activity.pendingArrivalUnits=2;expect(first(f).state).toBe('UNKNOWN');
  activity.pendingArrivalUnits=1;activity.pendingArrivalUnitIds=[unitId];activity.inHouseUnitIds=null;
  expect(first(f).state).toBe('UNKNOWN');
  activity.inHouseUnitIds=[];f.today.housekeeping[0].roomBlocked=true;expect(first(f).state).toBe('BLOCKED');
  f.today.housekeeping[0].roomBlocked=false;f.current=false;expect(first(f).state).toBe('UNKNOWN');
  f.current=true;f.today.housekeeping[0].occupancyState='OCCUPIED';f.today.housekeeping[0].roomOccupied=true;
  activity.inHouseUnits=1;activity.inHouseUnitIds=[unitId];expect(first(f).state).toBe('OCCUPIED');
 });
 it('moves an exact incoming assignment from unconfirmed readiness to inspected and then checked in',()=>{
  const f=fixture(),proofs=f.proofs;
  Object.assign(f.today.activity!,{pendingArrivalUnits:1,pendingArrivalUnitIds:[unitId],inHouseUnits:0,inHouseUnitIds:[]});
  f.proofs=[];expect(first(f).state).toBe('ASSIGNED');
  f.proofs=proofs;expect(first(f).state).toBe('INCOMING');
  Object.assign(f.today.activity!,{pendingArrivalUnits:0,pendingArrivalUnitIds:[],inHouseUnits:1,inHouseUnitIds:[unitId]});
  Object.assign(f.today.housekeeping[0],{roomOccupied:true,occupancyState:'OCCUPIED'});
  expect(first(f).state).toBe('OCCUPIED');
 });
 it('colors a verified unit from its own arrival segment when another booking has partly checked in',()=>{
  const f=fixture();
  const segment=(id:string,roomStatus:string)=>({reservationRoomID:id,roomID:id,roomCheckIn:date,roomCheckOut:'2026-12-04',roomStatus,adults:1,children:0});
  const raw=[{reservationID:'incoming',status:'confirmed',rooms:[segment(unitId,'not_checked_in')]},
   {reservationID:'group',status:'checked_in',rooms:[segment('other-a','in_house'),segment('other-b','not_checked_in')]}];
  const project=()=>{f.today.activity=cloudbedsActivity(date,raw,[],[]);return first(f)};
  f.today.arrivals=[stay('incoming','confirmed'),stay('group','checked_in','other-a')];
  expect(project()).toMatchObject({state:'INCOMING',inspectedToday:true});
  raw[1].rooms[1].roomID=unitId;
  expect(project().state).toBe('UNKNOWN');
  raw[0].rooms[0].roomID='other-c';
  expect(project().state).toBe('INCOMING');
  raw[1].rooms[1].roomID='other-b';
  f.today.arrivals[0]=stay('incoming','confirmed','other-c');
  expect(project().state).toBe('VACANT');
  raw[1].rooms[1].roomID='';
  expect(project()).toMatchObject({state:'VACANT',pendingArrivalCount:0,inspectedToday:true});
  expect(f.today.activity).toMatchObject({pendingArrivalUnits:2,unassignedPendingArrivalUnits:1});
 });
 it('renders inspected free only with matching current turnover, original audit and last-use identity',()=>{const f=fixture(),before=JSON.stringify(f);expect(first(f).state).toBe('VACANT');expect(first(f).inspectedToday).toBe(true);expect(JSON.stringify(f)).toBe(before)});
 it('uses exact active incoming unit only after inspection',()=>{const f=fixture();f.today.arrivals=[stay('incoming','confirmed')];f.today.activity!.pendingArrivalUnits=1;expect(first(f).state).toBe('INCOMING');f.today.arrivals[0].assignedRooms=[{roomID:'other-unit',roomName:'2 - bed 2'}];expect(first(f).state).toBe('VACANT')});
 it.each(['canceled','cancelled','no_show','checked_out'])('does not retain %s assignment',status=>{const f=fixture();f.today.arrivals=[stay('incoming',status)];expect(first(f).state).toBe('VACANT')});
 it.each(['OPEN','IN_PROGRESS','SUBMITTED'] as const)('keeps turnover overlap visible for %s instead of incoming',status=>{const f=fixture();f.today.arrivals=[stay('incoming','confirmed')];f.work[workId]={status,evidence:[]};expect(first(f).state).toBe(status==='SUBMITTED'?'INSPECTION':'CLEANING')});
 it('checkout or a clean PMS flag alone cannot earn ready',()=>{const f=fixture();f.work={};expect(first(f).state).toBe('CLEANING');f.turnover=[];expect(first(f).state).toBe('UNKNOWN')});
 it.each(['unitId','reservationId','sourceRef','requirementId','verifiedAt','propertyId'] as const)('does not adopt an unrelated or absent %s proof',key=>{const f=fixture();f.proofs[0][key]='wrong';expect(first(f).state).toBe('UNKNOWN')});
 it('rejects a later or ambiguous use of the same physical unit',()=>{const f=fixture();f.today.departures.push(stay('later-use','checked_out'));expect(first(f).state).toBe('UNKNOWN');f.today.departures=[stay('different-use','checked_out')];expect(first(f).state).toBe('UNKNOWN')});
 it('does not replace original provider status with a projected departure or stale arrival label',()=>{const f=fixture();f.today.departures[0].sourceStatus='in_house';expect(first(f).state).toBe('UNKNOWN');f.today.departures[0].sourceStatus='checked_out';f.today.arrivals=[{...stay('canceled-arrival','confirmed'),sourceStatus:'cancelled'}];expect(first(f).state).toBe('VACANT')});
 it('requires a new inspection for a later room-move cycle',()=>{const f=fixture();f.turnover[0].readinessReason='ROOM_MOVE';f.turnover[0].roomMoveId='new-move';f.turnover[0].assignmentChangedAt='2026-12-03T17:00:00Z';expect(first(f).state).toBe('UNKNOWN');f.turnover[0].assignmentChangedAt='2026-12-03T16:00:00Z';f.turnover[0].requirementSourceRef=workId+':move:new-move';f.proofs[0].roomMoveId='new-move';f.proofs[0].sourceRef=f.turnover[0].requirementSourceRef;expect(first(f).state).toBe('VACANT')});
 it('current occupancy remains checked in independently of saved inspection',()=>{const f=fixture();f.today.housekeeping[0].occupancyState='OCCUPIED';f.today.housekeeping[0].roomOccupied=true;f.today.inHouse=[stay('current','checked_in')];expect(first(f)).toMatchObject({state:'OCCUPIED',inspectedToday:true})});
 it('retains the independent inspected-today fact after turnover membership changes without inventing readiness',()=>{const f=fixture();f.turnover=[];expect(first(f)).toMatchObject({state:'UNKNOWN',inspectedToday:true});f.today.housekeeping[0].occupancyState='OCCUPIED';f.today.housekeeping[0].roomOccupied=true;expect(first(f)).toMatchObject({state:'OCCUPIED',inspectedToday:true});f.proofs[0].unitId='other-unit';expect(first(f).inspectedToday).toBe(false)});
 it('does not hide contradictory occupancy under a ready state',()=>{const f=fixture();f.today.housekeeping[0].occupancyState='INCOMPLETE';expect(first(f).state).toBe('UNKNOWN')});
 it('distinguishes Cloudbeds blocks from House OS holds and preserves both',()=>{const f=fixture();f.holds.add(unitId);expect(first(f)).toMatchObject({state:'BLOCKED',houseHold:true,cloudbedsBlock:false});f.today.housekeeping[0].roomBlocked=true;expect(first(f)).toMatchObject({state:'BLOCKED',houseHold:true,cloudbedsBlock:true})});
 it('missing hold or assignment coverage cannot supply free or incoming',()=>{const f=fixture();f.holdsKnown=false;expect(first(f).state).toBe('UNKNOWN');f.holdsKnown=true;f.today.activity!.diagnostics.arrivals.state='INCOMPLETE';f.today.activity!.pendingArrivalUnits=null;expect(first(f).state).toBe('UNKNOWN')});
 it('does not turn uncertain or double incoming assignment into a promise',()=>{const f=fixture();f.today.arrivals=[stay('a','confirmed'),stay('b','confirmed')];expect(first(f).state).toBe('UNKNOWN');f.today.arrivals=[stay('a','unknown')];expect(first(f).state).toBe('UNKNOWN')});
 it('does not confuse incomplete guest counts with unavailable physical assignment coverage',()=>{const f=fixture();f.today.activity!.diagnostics.arrivals.state='INCOMPLETE';f.today.activity!.diagnostics.arrivals.unresolvedRecords=1;expect(first(f).state).toBe('VACANT');f.today.activity!.pendingArrivalUnits=1;expect(first(f).state).toBe('UNKNOWN')});
 it('expires BOTH original source and confirmation rather than renewing old truth',()=>{const f=fixture();f.today.asOf=date+'T17:10:00Z';f.confirmedAt=date+'T17:20:00Z';expect(first(f).state).toBe('UNKNOWN');expect(inventoryMapCurrent({asOf:date+'T17:20:00Z',confirmedAt:date+'T17:19:00Z',date},now)).toBe(false)});
 it('keeps real private rooms singular and unknown inventory unexpanded',()=>{const f=fixture();f.today.housekeeping=[{...f.today.housekeeping[0],roomID:'private',roomName:'1 PR el aqua melon f1'}];let m=buildHouseInventoryMap(f);expect(m.rooms.find(r=>r.roomId==='room-1')!.units).toHaveLength(1);expect(m.rooms.find(r=>r.roomId==='room-11')!.units).toHaveLength(0);f.today.housekeeping.push({...f.today.housekeeping[0],roomID:'duplicate'});m=buildHouseInventoryMap(f);expect(m.rooms.find(r=>r.roomId==='room-1')).toMatchObject({mappingUnknown:true,units:[]})});
 it('does not duplicate repeated physical IDs or bed labels into healthy states',()=>{const f=fixture();f.today.housekeeping.push({...f.today.housekeeping[0]});expect(buildHouseInventoryMap(f).rooms.find(r=>r.roomId==='room-2')!.units.every(u=>u.state==='UNKNOWN')).toBe(true)});
 it('keeps raw private stay/actor identifiers out of the public inventory projection',()=>{const json=JSON.stringify(buildHouseInventoryMap(fixture()));expect(json).not.toContain('old-stay');expect(json).not.toContain('Synthetic guest');expect(json).not.toContain('Synthetic inspector');expect(json).not.toContain('synthetic-requirement')});
});
it('Room 01 goes directly to inspection with the same released-bed handoff as Reception',()=>{
 const f=fixture(),id='45579439718538-0',workId='turnover-'+date+'-'+id;
 Object.assign(f.today.housekeeping[0],{roomID:id,roomName:'1 PR el aqua melon f1'});
 Object.assign(f.turnover[0],{id:workId,roomID:id,houseRoomId:'room-1',ownerFunction:'Cleaning',mappingConfidence:'EXACT_ID',releaseState:'RELEASED'});
 f.work={};f.proofs=[];f.today.arrivals=[stay('incoming','confirmed',id)];f.today.activity!.pendingArrivalUnits=1;
 f.today.asOf=f.confirmedAt=date+'T18:59:00Z';f.now=Date.parse(f.today.asOf);
 const queue={property:f.today.property,date,asOf:f.today.asOf,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:f.turnover,turnoverTraining:{propertyId:f.today.property.id,enabled:true,available:true,revision:1}} as CloudbedsWorkQueue;
 const project=()=>buildHouseInventoryMap({...f,training:trainingContextForQueue(queue)}).rooms.find(r=>r.roomId==='room-1')!.units[0];
 expect(awaitingBedInspections(queue,f.work,f.holds,date,f.now)).toBe(1);
 expect(project()).toMatchObject({state:'INSPECTION',inspectedToday:false});
 expect(project().inspectionChange).toBeUndefined();
 queue.turnoverTraining!.enabled=false;
 expect(project().state).toBe('CLEANING');
 queue.turnoverTraining!.enabled=true;
 f.work[workId]={status:'REJECTED',evidence:[]};
 expect(project().reason).toMatch(/rework/);
 expect(project().inspectionChange).toEqual({at:f.now+60000,state:'INSPECTION'});
 f.now+=60000;
 expect(project()).toMatchObject({state:'INSPECTION',reason:'Reinspect after rework'});
 f.work={};
 expect(awaitingBedInspections(queue,f.work,f.holds,date,f.now)).toBe(1);
 expect(project()).toMatchObject({state:'INSPECTION',inspectedToday:false});
 f.holds.add(id);expect(project().state).toBe('BLOCKED');expect(awaitingBedInspections(queue,f.work,f.holds,date,f.now)).toBe(0);
});
