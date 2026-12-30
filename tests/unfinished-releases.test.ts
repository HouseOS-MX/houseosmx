import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {roomMoveBlockContext,roomMoveHandledByTurnover} from '@/domain/room-move-handoff';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {mergeCloudbedsTodaySnapshots} from '@/server/cloudbeds-departures';
import {it,expect,vi} from 'vitest';
import {unfinishedReleases} from '@/server/unfinished-releases';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {completedUnitUses,useTag} from '@/server/map-unit-use';
import {cloudbedsActivity} from '@/domain/cloudbeds-activity';
import {priorInspectionCoversUse} from '@/server/map-prior-inspections';
import {buildHouseInventoryMap, type MapInspectionProof} from '@/domain/house-inventory-map';
import {createTurnoverAcceptanceRecord, TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {trainingContextForQueue,verificationBedList} from '@/domain/turnover-training';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';

const date='2026-12-13',asOf=date+'T20:10:00Z',propertyId='8335835769864192';
const pass:MapInspectionProof={unitId:'A',workId:'turnover-2026-12-12-A',sourceRef:'turnover-2026-12-12-A',
 reservationId:'fixture',requirementId:'test',roomMoveId:null,verifiedAt:'2026-12-12T21:00:00Z',propertyId};
function fixture(){
 const release={date:'2026-12-12',stay:useTag('fixture'),segment:useTag('fixture-segment')};
 const today={property:{id:propertyId},date,asOf,counts:{housekeepingAvailable:true,departures:0,arrivals:1},
  activity:{inHouseUnits:0,inHouseUnitIds:[],pendingArrivalUnits:1,pendingArrivalUnitIds:['A'],lateArrivalUnitIds:[]},
  departures:[],inHouse:[],arrivals:[{reservationID:'next',status:'confirmed',assignedRooms:[{roomID:'A',roomName:'1 PR el aqua melon f1'}]}],
  housekeeping:['1 PR el aqua melon f1','2 - bed 4'].map((roomName,i)=>({roomID:i?'B':'A',roomName,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT'})),
  completedMapUses:{},lastOccupiedAt:{A:'2026-12-12T13:40:00Z'},mapUseHistory:{from:'2026-12-01',through:'2026-12-12',units:{A:release,B:release}}
 } as unknown as CloudbedsTodaySnapshot;
 today.unfinishedReleases=unfinishedReleases(today,[],[{...pass,verifiedAt:'2026-12-06T22:00:00Z'}]);
 return today;
}
function build(today:CloudbedsTodaySnapshot,current=true){
 return {...buildCloudbedsOperationsQueue(today,{sourceConfirmation:{at:asOf,current},trainingPolicy:{enabled:true,available:true,propertyId,revision:1}}),sourceFreshness:'LIVE' as const};
}
it('recovers the private room once and the dorm bed once without manufacturing a departure or a pass',()=>{
 const today=fixture(),queue=build(today);
 expect(queue.counts.departures).toBe(0);
 expect(verificationBedList(queue,{},new Set(),new Date(asOf)).map(i=>i.roomID)).toEqual(['A','B']);
 expect(queue.turnover.every(t=>t.readinessReason==='PRIOR_RELEASE')).toBe(true);
 expect(unfinishedReleases(today,[],[pass])).not.toHaveProperty('A');
 expect(unfinishedReleases(today,[],[])).toHaveProperty('A');
 expect(activeBlockingTurnoverDefects([{sourceWorkId:'turnover-2026-12-12-A',defectImpact:'BLOCKING',status:'OPEN'} as never],'turnover-2026-12-13-A_prior')).toHaveLength(1);
});
it('requires a linked physical acceptance and retains it after rollover until later use',()=>{
 const today=fixture(),queue=build(today),item=queue.turnover.find(t=>t.roomID==='A')!;
 const proof={...pass,workId:item.id,sourceRef:item.id,reservationId:item.reservationID,verifiedAt:asOf};
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Desk',asOf);
 const work={[item.id]:{status:'VERIFIED' as const,evidence:[],acceptance}};
 const state=(proofs:MapInspectionProof[],saved:typeof work|{}={})=>buildHouseInventoryMap({
  today,current:true,confirmedAt:asOf,now:Date.parse(asOf),workCurrent:true,holdsKnown:true,
  holds:new Set(),roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
  work:saved,proofs,requirementIds:new Map([[item.id,'test']])
 }).rooms[0].units[0];
 expect(state([]).state).toBe('INSPECTION');
 expect(state([],work).state).toBe('ASSIGNED');
 expect(state([proof],work)).toMatchObject({state:'INCOMING',inspectedToday:true});
 expect(verificationBedList(queue,work,new Set(),new Date(asOf)).map(i=>i.roomID)).toEqual(['B']);
 const next={...today,date:'2026-12-14',asOf:'2026-12-14T20:00:00Z'};
 expect(unfinishedReleases(next,[],[proof])).not.toHaveProperty('A');
 expect(priorInspectionCoversUse(proof,next,today.mapUseHistory!.units,[])).toBe(true);
 next.lastOccupiedAt={A:'2026-12-13T21:00:00Z'};
 expect(priorInspectionCoversUse(proof,next,today.mapUseHistory!.units,[])).toBe(false);
});
it('never releases on assignment alone or with stale, blocked, occupied, ambiguous or later conflicting evidence',()=>{
 const today=fixture(),a=today.housekeeping[0];
 expect(build(today,false).turnover).toHaveLength(0);
 expect(build({...today,unfinishedReleases:{}}).turnover).toHaveLength(0);
 for(const change of [{roomOccupied:true},{roomBlocked:true},{sourceRoomOccupied:true},{refusedService:true},{blockKnown:false}]){
  expect(build({...today,housekeeping:[{...a,...change}]}).turnover).toHaveLength(0);
 }
 expect(build({...today,housekeeping:[a,a]}).turnover).toHaveLength(0);
 expect(build({...today,activity:undefined}).turnover).toHaveLength(0);
 expect(build({...today,lastOccupiedAt:{A:asOf}}).turnover.map(t=>t.roomID)).toEqual(['B']);
 expect(build({...today,completedMapUses:{A:{date,stay:'other',segment:'other'}}}).turnover.map(t=>t.roomID)).toEqual(['B']);
});
it('carries a physical room move and ignores an unused reservation change',()=>{
 const today=fixture();
 const move={id:'fixture-move',operatingDate:'2026-12-12',fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',detectedAt:'2026-12-12T21:15:00Z',removedUnits:[{roomID:'A'}],addedUnits:[{roomID:'B'}]};
 expect(unfinishedReleases(today,[move as never],[pass])).toHaveProperty('A');
 expect(unfinishedReleases(today,[{...move,fromPhase:'ARRIVAL'} as never],[pass])).not.toHaveProperty('A');
});
it('does not transfer a prior inspection to another checkout on the same day',()=>{
 const today=fixture();
 today.departures=[{reservationID:'new',guestName:'New',checkIn:'2026-12-12',checkOut:date,status:'checked_out',occupiedUnits:1,assignedRooms:[today.housekeeping[0]]} as never];
 const current=build(today).turnover.filter(t=>t.roomID==='A');
 expect(current).toHaveLength(1);
 expect(current[0]).toMatchObject({id:'turnover-2026-12-13-A',readinessReason:'DEPARTURE',reservationID:'new'});
});

it('ignores Apapacho DND on a prior release but keeps an explicit service refusal until it clears',()=>{
 const today=fixture();
 today.housekeeping[0].doNotDisturb=true;
 today.housekeeping[0].refusedService=true;
 const project=()=>{
  const queue=build(today);
  const map=buildHouseInventoryMap({today,current:true,confirmedAt:asOf,now:Date.parse(asOf),workCurrent:true,holdsKnown:true,
   holds:new Set(),roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
   work:{},proofs:[],requirementIds:new Map()});
  return {unit:map.rooms[0].units[0],ids:verificationBedList(queue,{},new Set(),new Date(asOf)).map(item=>item.roomID)};
 };
 const held=project();
 expect(held.unit.entryHold).toBe('Service refused');
 expect(held.ids).not.toContain('A');
 today.housekeeping[0].refusedService=false;
 const clear=project();
 expect(clear.unit.state).toBe('INSPECTION');
 expect(clear.ids).toContain('A');
});

function recheckFixture(roomID:string,roomName:string){
 const today=fixture();
 today.housekeeping=[{...today.housekeeping[0],roomID,roomName}];
 today.unfinishedReleases={};
 today.mapUseHistory!.units={[roomID]:today.mapUseHistory!.units.A};
 today.activity!.pendingArrivalUnitIds=[roomID];
 today.arrivals[0].assignedRooms=[{roomID,roomName}];
 return today;
}
function inspectionView(today:CloudbedsTodaySnapshot,work:Record<string,CloudbedsWorkState>={},proofs:MapInspectionProof[]=[]){
 const queue=build(today);
 const map=buildHouseInventoryMap({today,current:true,confirmedAt:today.asOf,now:Date.parse(today.asOf),workCurrent:true,holdsKnown:true,
  holds:new Set(),roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
  work,proofs,requirementIds:new Map(queue.turnover.map(item=>[item.id,'test']))});
 return {unit:map.rooms.flatMap(r=>r.units)[0],items:verificationBedList(queue,work,new Set(),new Date(today.asOf),true),queue};
}
it('routes an ended block on one pending bed of a checked-in group past only an old automatic move',()=>{
 vi.useFakeTimers({toFake:['Date']});
 try{
  vi.setSystemTime(new Date(asOf));
  const id='123-3',today=recheckFixture(id,'6 - bed 5');
  const previous=structuredClone(today);
  previous.housekeeping[0].roomBlocked=true;
  previous.lastOccupiedAt={[id]:'2026-12-11T22:00:00Z'};
  today.inHouse=[{...today.arrivals[0],status:'checked_in',assignedRooms:[...today.arrivals[0].assignedRooms,{roomID:'123-4',roomName:'6 - bed 6'}]}];
  Object.assign(today.activity!,{inHouseUnits:1,inHouseUnitIds:['123-4']});
  const blocked=mergeCloudbedsTodaySnapshots(null,previous);
  expect(inspectionView(blocked).unit.cloudbedsBlock).toBe(true);
  expect(inspectionView(blocked).items).toHaveLength(0);
  const next=mergeCloudbedsTodaySnapshots(blocked,today);
  const {unit,items,queue}=inspectionView(next);
  expect(unit).toMatchObject({state:'INSPECTION',bedNumber:5,pendingArrivalCount:1});
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({roomID:id,conditionCheck:'BLOCK_ENDED',workReleased:true,roomOccupied:false});
  const row={id:'FD-AUTO-MOVE-R1-123-3-2026-12-08',reservationID:'R1',category:'Room move turnover',
   immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic',time:'2026-12-08T19:30:00Z',severity:'medium',
   detail:'Cloudbeds assignment moved from Room 6 Bed 5 to Room 25 Bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',
   guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-6',blockedUnitIds:[id],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'} as GuestCase;
  const context=roomMoveBlockContext(queue,{});
  expect(roomMoveHandledByTurnover(row,context)).toBe(true);
  expect(roomMoveHandledByTurnover({...row,containment:true},context)).toBe(false);
  expect(roomMoveHandledByTurnover(row,{...context,items:[...items,...items]})).toBe(false);
  expect(roomMoveHandledByTurnover(row,{...context,items:[{...items[0],roomBlocked:true}]})).toBe(false);
  expect(roomMoveHandledByTurnover(row,{...context,asOf:'2026-12-13T19:00:00Z'})).toBe(false);
 }finally{vi.useRealTimers();}
});
function blockedSplitStay(){
 const today=recheckFixture('A','6 - bed 5');
 const rooms=[
  {roomID:'A',reservationRoomID:'old',roomCheckIn:'2026-12-09',roomCheckOut:'2026-12-11',roomStatus:'checked_out',adults:1,children:0},
  {roomID:'B',reservationRoomID:'active',roomCheckIn:'2026-12-11',roomCheckOut:'2026-12-16',roomStatus:'in_house',adults:1,children:0}
 ];
 const group={reservationID:'split',status:'checked_in',rooms};
 today.inHouse=[{...today.arrivals[0],reservationID:group.reservationID,status:group.status,checkIn:rooms[0].roomCheckIn,
  checkOut:rooms[1].roomCheckOut,assignedRooms:[...today.arrivals[0].assignedRooms,{roomID:'B',roomName:'6 - bed 6'}]}];
 today.arrivals=[];today.counts.arrivals=0;
 today.activity=cloudbedsActivity(date,[],[],[group],[]);
 today.completedMapUses=completedUnitUses([group],'2026-12-01',date);
 today.mapUseHistory!.units=completedUnitUses([group],'2026-12-01','2026-12-12');
 today.lastOccupiedAt={A:'2026-12-11T13:40:00Z'};
 today.housekeeping[0].blockKnown=true;
 delete today.housekeeping[0].occupancyState;
 today.housekeeping.push({...today.housekeeping[0],roomID:'B',roomName:'6 - bed 6',roomOccupied:true});
 today.unfinishedReleases=unfinishedReleases(today,[],[]);
 const blocked=structuredClone(today);
 blocked.date='2026-12-12';blocked.asOf='2026-12-13T05:55:00Z';
 blocked.housekeeping[0].roomBlocked=true;
 return {blocked,today};
}
it('requires one fresh inspection after an overnight block on the old bed of a still checked-in split stay',()=>{
 const {blocked,today}=blockedSplitStay();
 const midnight=mergeCloudbedsTodaySnapshots(blocked,{...today,asOf:date+'T06:00:00Z'});
 expect(midnight.turnoverDay?.unblocked).toEqual(['A']);
 const next=mergeCloudbedsTodaySnapshots(midnight,{...today,unfinishedReleases:midnight.unfinishedReleases});
 expect(next.turnoverDay?.unblocked).toEqual(['A']);
 const {items,unit,queue}=inspectionView(next);
 expect(items).toHaveLength(1);
 expect(items[0]).toMatchObject({roomID:'A',conditionCheck:'BLOCK_ENDED',workReleased:true,roomOccupied:false,
  readinessReason:'PRIOR_RELEASE',priorReleaseDate:'2026-12-11'});
 expect(queue.counts.departures).toBe(0);
 expect(unit).toMatchObject({state:'INSPECTION',bedNumber:5,inspectedToday:false});
 expect(next.housekeeping[1]).toMatchObject({roomID:'B',roomOccupied:true});
 const [item]=items,verifiedAt='2026-12-12T21:00:00Z';
 const before={...pass,workId:item.id,sourceRef:item.id,reservationId:item.reservationID,verifiedAt};
 const work={[item.id]:{status:'VERIFIED' as const,evidence:[],
  acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Independent',verifiedAt)}};
 const reread=structuredClone(today);
 reread.housekeeping[0].sourceRoomOccupied=false;
 const refreshed=mergeCloudbedsTodaySnapshots(next,{...reread,unfinishedReleases:next.unfinishedReleases,asOf:date+'T20:12:00Z'});
 const old=inspectionView(refreshed,work,[before]);
 expect(old.unit.state).toBe('INSPECTION');
 expect(old.items.map(row=>row.id)).toEqual([item.id]);
 expect(verificationBedList(queue,{},new Set(['A']),new Date(asOf),true)).toHaveLength(0);
});
it('holds the old bed on a split stay when vacancy, checkout linkage or permission to enter is uncertain',()=>{
 const {blocked,today}=blockedSplitStay();
 expect(inspectionView(mergeCloudbedsTodaySnapshots(null,today)).items).toHaveLength(0);
 const changes:Record<string,(input:CloudbedsTodaySnapshot)=>void>={
  occupied:t=>Object.assign(t.activity!,{inHouseUnits:2,inHouseUnitIds:['A','B']}),
  partial:t=>{t.activity!.diagnostics.inHouse.state='INCOMPLETE'},
  missing:t=>{t.activity!.inHouseUnitIds=null},
  activeSiblingMissing:t=>Object.assign(t.activity!,{inHouseUnitIds:[],inHouseUnits:0}),
  differentStay:t=>{t.mapUseHistory!.units.A.stay=useTag('other')},
  providerOccupied:t=>{t.housekeeping[0].roomOccupied=true},
  ambiguous:t=>{t.completedMapUses!.A.segment=null},
  mismatch:t=>{t.mapUseHistory!.units.A.segment=useTag('different')},
  unrelated:t=>{t.inHouse[0].reservationID='unrelated'},
  duplicate:t=>{t.housekeeping.push({...t.housekeeping[0]})},
  reblocked:t=>{t.housekeeping[0].roomBlocked=true},
  unknown:t=>{t.housekeeping[0].blockKnown=false},
  refusal:t=>{t.housekeeping[0].refusedService=true},
  conflicting:t=>{t.housekeeping[0].sourceRoomOccupied=true},
  lateArrival:t=>{t.activity!.lateArrivalUnitIds=['A']},
  newerUse:t=>{t.lastOccupiedAt!.A='2026-12-12T17:00:00Z'},
  staleHistory:t=>{t.mapUseHistory!.through='2026-12-11'},
  differentProperty:t=>{t.property.id='other'},
  checkoutToday:t=>{t.activity!.checkoutUnitIds=['A']}
 };
 for(const [reason,change] of Object.entries(changes)){
  const input=structuredClone(today);
  change(input);
  expect(inspectionView(mergeCloudbedsTodaySnapshots({...blocked,lastOccupiedAt:input.lastOccupiedAt},input)).items,reason).toHaveLength(0);
 }
});

it('keeps an unused assigned bed out of the queue, but requires fresh proof after observed occupancy ends',()=>{
 const today=recheckFixture('A','19 - bed 4'),previous=structuredClone(today);
 expect(inspectionView(mergeCloudbedsTodaySnapshots(previous,today)).items).toHaveLength(0);
 previous.lastOccupiedAt={A:date+'T17:35:00Z'};
 const next=mergeCloudbedsTodaySnapshots(previous,today);
 const {unit,items}=inspectionView(next);
 expect(unit).toMatchObject({state:'INSPECTION',bedNumber:4});
 expect(items).toHaveLength(1);
 const item=items[0];
 expect(item.conditionCheck).toBe('OCCUPANCY_ENDED');
 const saved=(at:string)=>({[item.id]:{status:'VERIFIED' as const,evidence:[],
  acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Desk',at)}});
 const old=inspectionView(next,saved(date+'T17:31:00Z'));
 expect(old.unit.state).toBe('INSPECTION');
 expect(old.items).toHaveLength(1);
 const proof={...pass,workId:item.id,sourceRef:item.id,reservationId:item.reservationID,verifiedAt:asOf};
 const verified=inspectionView(next,saved(asOf),[proof]);
 expect(verified.unit.state).toBe('INCOMING');
 expect(verified.items).toHaveLength(0);
 const refreshed=mergeCloudbedsTodaySnapshots(next,{...today,unfinishedReleases:next.unfinishedReleases,asOf:date+'T20:12:00Z'});
 expect(refreshed.unfinishedReleases?.A.checkAfter).toBe(asOf);
 const tomorrow={...next,date:'2026-12-14',asOf:'2026-12-14T20:00:00Z',mapUseHistory:{...next.mapUseHistory!,through:date}};
 expect(unfinishedReleases(tomorrow,[],[pass]).A.checkAfter).toBe(asOf);
 expect(unfinishedReleases(tomorrow,[],[proof])).not.toHaveProperty('A');
 expect(priorInspectionCoversUse(proof,tomorrow,tomorrow.mapUseHistory.units,[])).toBe(true);
});
it('requires reliable exact vacancy, even with no previous checkout on file',()=>{
 const today=recheckFixture('A','19 - bed 4');
 today.mapUseHistory!.units={};
 const previous=structuredClone(today);
 previous.housekeeping[0].roomBlocked=true;
 const project=(input:CloudbedsTodaySnapshot)=>inspectionView(mergeCloudbedsTodaySnapshots(previous,input)).items;
 expect(project(today)).toHaveLength(1);
 expect(project({...today,activity:undefined})).toHaveLength(0);
 for(const change of [{roomOccupied:true},{roomBlocked:true},{sourceRoomOccupied:true},{refusedService:true},{blockKnown:false}]){
  expect(project({...today,housekeeping:[{...today.housekeeping[0],...change}]})).toHaveLength(0);
 }
 Object.assign(today.activity!,{inHouseUnitIds:['A'],inHouseUnits:1});
 expect(project(today)).toHaveLength(0);
});

it.each([['8 - bed 3','room-8'],['1 PR el aqua melon f1','room-1']])('hands a carried move to the exact inspection once for %s', (label,roomId)=>{
 vi.useFakeTimers({toFake:['Date']});
 try{
  vi.setSystemTime(new Date(asOf));
  const id='123-3',today=recheckFixture(id,label),previous='2026-12-12';
  const move={id:'fixture-move',operatingDate:previous,fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',
   detectedAt:'2026-12-13T04:50:28Z',removedUnits:[{roomID:id}],addedUnits:[{roomID:'123-9'}]};
  today.lastOccupiedAt={[id]:'2026-12-13T04:45:00Z'};
  today.unfinishedReleases=unfinishedReleases(today,[move as never],[]);
  const row={id:'FD-AUTO-MOVE-R1-123-3-'+previous,reservationID:'R1',category:'Room move turnover',
   immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic',time:'2026-12-13T04:50:40Z',severity:'medium',
   detail:'Cloudbeds assignment moved from '+label+' to Room 25 Bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',
   guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId,blockedUnitIds:[id],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'} as GuestCase;
  const before=structuredClone(row),queue=build(today),context=roomMoveBlockContext(queue,{}),item=queue.turnover[0];
  expect(item).toMatchObject({id:'turnover-'+date+'-'+id+'_prior',houseRoomId:roomId,readinessReason:'PRIOR_RELEASE'});
  const held=openBedBlockUnitIds([row],context);
  expect(held.has(id)).toBe(false);
  expect(verificationBedList(queue,{},held,new Date(asOf),true).map(t=>t.roomID)).toEqual([id]);
  const map=buildHouseInventoryMap({today,current:true,confirmedAt:asOf,now:Date.parse(asOf),workCurrent:true,holdsKnown:true,
   holds:held,roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
   work:{},proofs:[],requirementIds:new Map()});
  expect(map.rooms.flatMap(r=>r.units)[0]).toMatchObject({state:'INSPECTION',houseHold:false,inspectedToday:false});
  expect(row).toEqual(before);
  expect(openBedBlockUnitIds([row,{...row,id:'manual'}],context).has(id)).toBe(true);
  expect(roomMoveHandledByTurnover({...row,cleaningObstruction:{} as never},context)).toBe(false);
  expect(roomMoveHandledByTurnover({...row,humanAttribution:{updated:{} as never}},context)).toBe(false);
  expect(roomMoveHandledByTurnover(row,{...context,items:[item,item]})).toBe(false);
  expect(roomMoveHandledByTurnover(row,{...context,sourceFreshness:'STALE'})).toBe(false);
  for(const change of [{roomOccupied:true},{confirmedCheckIn:true},{roomBlocked:true},{entryHold:'Service refused'},
    {workReleased:false},{houseRoomId:'room-17'},{id:item.id.slice(0,-6)},{priorReleaseDate:undefined},
    {priorReleaseDate:'2026-12-11'},{priorReleaseDate:date},{conditionCheckAfter:asOf},{conditionCheck:'BLOCK_ENDED'}]){
   expect(roomMoveHandledByTurnover(row,{...context,items:[{...item,...change} as typeof item]})).toBe(false);
  }
 }finally{vi.useRealTimers();}
});

function dailyFixture(){
 const today=fixture();
 today.unfinishedReleases={};
 today.activity!.checkoutUnitIds=[];
 today.turnoverDay={overnight:['A','B'],blocked:[],unblocked:[],due:[]};
 return today;
}
it('lists daily vacancy checks for private rooms and dorms, including incoming assignments, once until inspected',()=>{
 const today=dailyFixture();
 const next=mergeCloudbedsTodaySnapshots(today,today);
 const view=inspectionView(next);
 expect(view.items.map(item=>item.roomID)).toEqual(['A','B']);
 expect(view.items.every(item=>item.conditionCheck==='DAILY_VACANCY')).toBe(true);
 expect(view.queue.counts.departures).toBe(0);
 const [item]=view.items;
 const refreshed=mergeCloudbedsTodaySnapshots(next,{...today,unfinishedReleases:next.unfinishedReleases,asOf:date+'T20:12:00Z'});
 expect(refreshed.unfinishedReleases).toEqual(next.unfinishedReleases);
 const work={[item.id]:{status:'VERIFIED' as const,evidence:[],
  acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Independent',asOf)}};
 const proof={...pass,workId:item.id,sourceRef:item.id,reservationId:item.reservationID,verifiedAt:asOf};
 expect(inspectionView(refreshed,work,[proof]).items.map(i=>i.roomID)).toEqual(['B']);
 expect(inspectionView(refreshed,work,[proof]).unit.state).toBe('INCOMING');
 expect(verificationBedList(view.queue,{},new Set(['B']),new Date(asOf)).map(i=>i.roomID)).toEqual(['A']);
 expect(build(next,false).turnover).toHaveLength(0);
});
it('does not duplicate checkouts, admit blocked or occupied units, or reuse a daily pass after a restriction',()=>{
 const today=dailyFixture();
 const next=mergeCloudbedsTodaySnapshots(today,today);
 const blocked=structuredClone(next);
 blocked.housekeeping[0].roomBlocked=true;
 blocked.housekeeping[1].roomOccupied=true;
 const held=mergeCloudbedsTodaySnapshots(next,blocked);
 expect(inspectionView(held).items).toHaveLength(0);
 expect(held.unfinishedReleases).toEqual({});
 const clear=mergeCloudbedsTodaySnapshots(held,{...today,unfinishedReleases:held.unfinishedReleases,asOf:date+'T20:11:00Z'});
 expect(clear.unfinishedReleases?.A).toMatchObject({checkReason:'BLOCK_ENDED',checkAfter:clear.asOf});
 today.activity!.checkoutUnitIds=['A'];
 today.housekeeping[1].refusedService=true;
 expect(inspectionView(mergeCloudbedsTodaySnapshots(null,today)).items).toHaveLength(0);
});
it('requires reliable coverage for morning and midday checks and never duplicates prior release work',()=>{
 const input=dailyFixture();
 input.turnoverDay!.overnight=[];
 const prior=fixture().unfinishedReleases!.A;
 input.unfinishedReleases={A:prior};
 const next=mergeCloudbedsTodaySnapshots(input,input);
 expect(next.unfinishedReleases?.A).toEqual(prior);
 expect(next.unfinishedReleases?.B?.checkReason).toBe('DAILY_VACANCY');
 expect(inspectionView(next).items).toHaveLength(2);
 const incomplete=structuredClone(next);
 incomplete.activity!.pendingArrivalUnits=2;
 expect(inspectionView(incomplete).items.map(i=>i.roomID)).not.toContain('B');
});
