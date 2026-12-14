import {beforeEach,expect,it,vi} from 'vitest';
import {carryPriorMapInspections,priorInspectionCoversUse} from '@/server/map-prior-inspections';
import {completedUnitUses,mergeUnitUses,useTag} from '@/server/map-unit-use';
import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import {INVENTORY_MAP_PROPERTY,type InventoryMap,type InventoryMapUnit,type MapInspectionProof} from '@/domain/house-inventory-map-presentation';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {RoomMoveEvent} from '@/domain/room-move';

const db=vi.hoisted(()=>({latest:vi.fn(),requirements:vi.fn(),documents:vi.fn(),moves:vi.fn()}));
vi.mock('@/server/binding-store',()=>({latestMapInspectionReceipts:db.latest,listRequirementsBySourceRefs:db.requirements}));
vi.mock('@/server/house-store',()=>({getSharedDocumentsRaw:db.documents,getSharedDocument:db.moves}));
vi.mock('@/server/turnover-three-s',()=>({TURNOVER_STANDARD_KEY:'std-cloudbeds-turnover'}));
const verifiedAt='2026-12-04T20:00:00Z',asOf='2026-12-08T19:00:00Z';
const unit=(id:string,bedNumber:number|null):InventoryMapUnit=>({unitId:id,bedNumber,state:'UNKNOWN',occupancy:'VACANT',cloudbedsBlock:false,cloudbedsBlockKnown:true,houseHold:false,inspectedToday:false,reason:'Exact released turnover unavailable'});
const map:InventoryMap={current:true,propertyId:INVENTORY_MAP_PROPERTY,date:'2026-12-08',asOf,confirmedAt:asOf,unplacedUnits:0,rooms:[
 {roomId:'26',mappingUnknown:false,units:[unit('private',null)]},{roomId:'02',mappingUnknown:false,units:[unit('bed1',1),unit('bed2',2)]}]};
const proof=(id:string):MapInspectionProof=>({verifiedAt,propertyId:map.propertyId,unitId:id,workId:'turnover-2026-12-04-'+id,sourceRef:'turnover-2026-12-04-'+id,reservationId:'stay-'+id,requirementId:'rq-'+id,roomMoveId:null});
const proofs=[proof('private'),proof('bed1')];
const uses=Object.fromEntries(proofs.map(p=>[p.unitId,{date:'2026-12-04',stay:useTag(p.reservationId),segment:'segment'}]));
const today={asOf,date:map.date,property:{id:map.propertyId},mapUseHistory:{from:'2026-12-03',through:'2026-12-07',units:uses},completedMapUses:{},lastOccupiedAt:{},activity:{inHouseUnitIds:[],inHouseUnits:0,pendingArrivalUnitIds:['bed1'],pendingArrivalUnits:1,lateArrivalUnitIds:[]}} as unknown as CloudbedsTodaySnapshot;
const states=(value:InventoryMap)=>value.rooms.flatMap(room=>room.units.map(u=>u.state));
const render=(pms=today)=>carryPriorMapInspections(map,pms,[],new Set(),[]);
beforeEach(()=>{
 db.latest.mockResolvedValue(proofs);
 db.moves.mockResolvedValue({state:{version:1,moves:[]}});
 db.requirements.mockResolvedValue(proofs.map(p=>({id:p.requirementId,sourceRef:p.sourceRef,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}})));
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Reception fixture',verifiedAt);
 db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-04',{state:Object.fromEntries(proofs.map(p=>[p.workId,{status:'VERIFIED',acceptance}]))}]]));
});
it('retains the inspected previous release for a late arrival across midnight until another use',async()=>{
 const last=uses.private,token=useTag(JSON.stringify(['private',last.date,last.stay,last.segment]));
 const verifiedAt='2026-12-07T06:40:00Z',workId='turnover-2026-12-07-private_prior';
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Reception fixture',verifiedAt);
 const pms={...today,asOf:'2026-12-08T09:00:00Z',activity:{...today.activity!,lateArrivalUnitIds:['private']}};
 db.latest.mockResolvedValue([{...proofs[0],verifiedAt,workId,sourceRef:workId,reservationId:token}]);
 db.requirements.mockResolvedValue([{id:proofs[0].requirementId,sourceRef:workId,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]);
 db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-07',{state:{[workId]:{status:'VERIFIED',acceptance}}}]]));
 expect(states(await render(pms))[0]).toBe('INCOMING');
 expect(states(await render({...pms,lastOccupiedAt:{private:'2026-12-08T08:00:00Z'}}))[0]).toBe('UNKNOWN');
});
it('keeps the inspected private room ready and the inspected dorm bed ready for its arrival after four days',async()=>{
 const result=await render();
 expect(states(result)).toEqual(['VACANT','INCOMING','UNKNOWN']);
 expect(result.rooms.flatMap(r=>r.units).every(u=>!u.inspectedToday)).toBe(true);
});
it('retains the pass if the turnover disappears on the same day and when verification occurs a day after checkout',()=>{
 const sameDay={...today,date:'2026-12-04'};
 expect(priorInspectionCoversUse(proofs[0],sameDay,uses,[])).toBe(true);
 expect(priorInspectionCoversUse({...proofs[0],verifiedAt:'2026-12-05T20:00:00Z'},today,uses,[])).toBe(true);
});
it('a later guest, checkout, move or rejection defeats an old pass on the affected unit',async()=>{
 expect(states(await render({...today,lastOccupiedAt:{private:'2026-12-06T20:09:00Z'}}))[0]).toBe('UNKNOWN');
 expect(states(await render({...today,completedMapUses:{private:{...uses.private,date:'2026-12-06'}}}))[0]).toBe('UNKNOWN');
 const move={fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',removedUnits:[{roomID:'private'}],addedUnits:[{roomID:'elsewhere'}],detectedAt:'2026-12-07T22:00:00Z'} as RoomMoveEvent;
 expect(priorInspectionCoversUse(proofs[0],today,uses,[move])).toBe(false);
 db.latest.mockResolvedValue([proofs[1]]); // The latest recorded decision for private was a rejection.
 expect(states(await render())).toEqual(['UNKNOWN','INCOMING','UNKNOWN']);
});
it('requires a later full pass by the recorded verifier to supersede an archived room move',async()=>{
 const check=async(date:string,items:Parameters<typeof carryPriorMapInspections>[2]=[])=>states(await carryPriorMapInspections(
  map,today,items,new Set(['private','bed1']),[],new Map([['private',date]])));
 expect(await check('2026-09-12')).toEqual(['UNKNOWN','UNKNOWN','UNKNOWN']);
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Reception fixture',verifiedAt);
 const save=(verifier:string)=>db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-04',{state:{
   [proofs[0].workId]:{status:'VERIFIED',acceptance,verifier}
 }}]]));
 save('Other');expect((await check('2026-09-12'))[0]).toBe('UNKNOWN');
 save('Reception fixture');expect((await check('2026-09-12'))[0]).toBe('VACANT');
 expect((await check('2026-12-04'))[0]).toBe('UNKNOWN');
 expect((await check('2026-09-12',[{roomID:'private'} as never]))[0]).toBe('UNKNOWN');
});
it('preserves active turnover, blocks and missing or stale evidence',async()=>{
 expect(states(await carryPriorMapInspections(map,today,[{roomID:'private'} as never],new Set(['bed1']),[]))).toEqual(['UNKNOWN','UNKNOWN','UNKNOWN']);
 const blocked={sourceWorkId:'turnover-2026-12-05-private',defectImpact:'BLOCKING',status:'OPEN'} as never;
 expect(states(await carryPriorMapInspections(map,today,[],new Set(),[blocked]))[0]).toBe('UNKNOWN');
 expect(states(await render({...today,mapUseHistory:{...today.mapUseHistory!,through:'2026-12-06'}}))).toEqual(['UNKNOWN','UNKNOWN','UNKNOWN']);
 db.moves.mockResolvedValue(null);
 expect(states(await render())).toEqual(['UNKNOWN','UNKNOWN','UNKNOWN']);
});
it('requires the complete saved physical checklist from the matching unit',async()=>{
 db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-04',{state:{[proofs[0].workId]:{status:'VERIFIED',acceptance:{verifiedAt}}}}]]));
 expect(states(await render())).toEqual(['UNKNOWN','UNKNOWN','UNKNOWN']);
});
it('counts only checked-out physical segments and vetoes ambiguous same-day use',()=>{
 const segment={roomID:'private',roomStatus:'checked_out',roomCheckIn:'2026-12-01',roomCheckOut:'2026-12-04',reservationRoomID:'r1'};
 const rows=[{reservationID:'stay-private',rooms:[segment,{...segment,roomID:'future',roomStatus:'not_checked_in'}]}];
 const history=completedUnitUses(rows,'2026-12-01','2026-12-07');
 expect(Object.keys(history)).toEqual(['private']);
 expect(history.private.stay).toBe(useTag('stay-private'));
 mergeUnitUses(history,completedUnitUses([{...rows[0],reservationID:'other'}],'2026-12-01','2026-12-07'));
 expect(history.private.stay).toBeNull();
 expect(()=>completedUnitUses([{reservationID:'x'}],'2026-12-01','2026-12-07')).toThrow();
});

it('recognizes a later physical inspection after an unused confirmed booking, only while the exact bed stays clear',async()=>{
 const {buildHouseInventoryMap}=await import('@/domain/house-inventory-map');
 const verified='2026-12-08T18:32:00Z',id='45588218425473-34',workId='turnover-'+map.date+'-'+id;
 const receipt={...proof(id),verifiedAt:verified,workId,sourceRef:workId};
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',verified);
 const work={[workId]:{status:'VERIFIED' as const,evidence:[],acceptance}};
 const room={roomID:id,roomName:'12 - bed 5'};
 const departure={...room,reservationID:receipt.reservationId,assignedRooms:[room],checkIn:'2026-12-07',checkOut:map.date,status:'checked_out',sourceStatus:'confirmed'};
 const last={date:'2026-12-07',stay:useTag('previous-use'),segment:useTag('previous-segment')};
 const pms={...today,completedMapUses:{},counts:{housekeepingAvailable:true},arrivals:[],inHouse:[],departures:[departure],
     housekeeping:[{...room,roomOccupied:false,occupancyState:'VACANT',roomBlocked:false,roomCondition:'dirty'}],
     lastOccupiedAt:{[id]:'2026-12-07T14:00:00Z'},mapUseHistory:{...today.mapUseHistory!,units:{[id]:last}},
     activity:{...today.activity!,pendingArrivalUnitIds:[id]}} as unknown as CloudbedsTodaySnapshot;
 const turnover=[{...room,id:workId,reservationID:receipt.reservationId,kind:'TURNOVER',readinessReason:'DEPARTURE',
     roomOccupied:false,roomBlocked:false,workReleased:true}] as import('@/domain/cloudbeds-work').CloudbedsWorkItem[];
 const input={today:pms,confirmedAt:asOf,current:true,workCurrent:true,holds:new Set<string>(),holdsKnown:true,roomHolds:new Set<string>(),
     turnover,work,requirementIds:new Map([[workId,receipt.requirementId]]),unconfirmed:new Set<string>(),proofs:[receipt],now:Date.parse(asOf)};
 db.latest.mockResolvedValue([receipt]);
 db.documents.mockResolvedValue(new Map([['housekeeping-'+map.date,{state:work}]]));
 db.requirements.mockResolvedValue([{id:receipt.requirementId,sourceRef:workId,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]);
 const project=async()=> (await carryPriorMapInspections(buildHouseInventoryMap(input),pms,turnover,input.unconfirmed,[]))
    .rooms.flatMap(r=>r.units).find(u=>u.unitId===id)!;
 expect(await project()).toMatchObject({state:'INCOMING',inspectedToday:true});
 expect(departure.sourceStatus).toBe('confirmed');
 input.holds.add(id);expect((await project()).state).toBe('BLOCKED');input.holds.clear();
 departure.sourceStatus='in_house';expect((await project()).state).toBe('ASSIGNED');departure.sourceStatus='confirmed';
 input.proofs=[];expect((await project()).state).toBe('ASSIGNED');input.proofs=[receipt];
 db.latest.mockResolvedValueOnce([{...receipt,reservationId:'different'}]);expect((await project()).state).toBe('ASSIGNED');
 pms.completedMapUses![id]={...last,date:map.date};expect((await project()).state).toBe('ASSIGNED');pms.completedMapUses={};
 pms.lastOccupiedAt![id]='2026-12-08T18:50:00Z';expect((await project()).state).toBe('ASSIGNED');
 pms.lastOccupiedAt={};expect((await project()).state).toBe('ASSIGNED');
});
