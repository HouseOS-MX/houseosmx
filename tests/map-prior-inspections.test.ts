import {beforeEach,expect,it,vi} from 'vitest';
import {cloudbedsActivity} from '@/domain/cloudbeds-activity';
import {buildHouseInventoryMap,bedReviewReason} from '@/domain/house-inventory-map';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {caseRow} from './helpers/commissioning-room-move-fixture';
import {inspectedMoves,inspectedMoveCase} from '@/domain/inspected-moves';
import {carryPriorMapInspections,priorInspectionCoversUse} from '@/server/map-prior-inspections';
import {completedUnitUses,mergeUnitUses,useTag,type UnitUse} from '@/server/map-unit-use';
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
vi.mock('@/server/cloudbeds-sync',()=>({}));
vi.mock('@/server/room-move-store',()=>({}));
vi.mock('@/server/turnover-training',()=>({}));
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
it('preserves prior passes for a mixed group with one unassigned segment and no evidence for bed2',async()=>{
 const rooms=['bed1',null].map((roomID,i)=>({reservationRoomID:String(i),roomID,roomCheckIn:today.date,roomCheckOut:'2026-12-10',roomStatus:'not_checked_in',adults:1,children:0}));
 const activity=cloudbedsActivity(today.date,[{reservationID:'mixed',status:'confirmed',rooms}],[],[],[]);
 expect(states(await render({...today,activity}))).toEqual(['VACANT','INCOMING','UNKNOWN']);
});
it('keeps the inspected private room ready and the inspected dorm bed ready for its arrival after four days',async()=>{
 const result=await render();
 expect(states(result)).toEqual(['VACANT','INCOMING','UNKNOWN']);
 expect(result.rooms.flatMap(r=>r.units).every(u=>!u.inspectedToday)).toBe(true);
});

it.each([true,false])('keeps a verified bed after group booking overlap, incoming=%s',async incoming=>{
 const id='45588218425473-0',room={roomID:id,roomName:'2 - bed 1'};
 const receipt=proof(id),last={date:'2026-12-04',stay:useTag(receipt.reservationId),segment:'past'};
 const group={...room,reservationID:receipt.reservationId,guestName:'Fixture',assignedRooms:[room,{roomID:'other',roomName:'2 - bed 2'}],
   status:'checked_in',checkIn:'2026-12-02',checkOut:map.date,occupiedUnits:2};
 const diagnostic={state:'COMPLETE',unassignedUnits:0,unresolvedRecords:0};
 const pms={...today,counts:{housekeepingAvailable:true},arrivals:[],inHouse:incoming?[group,{...group,reservationID:'other-group'}]:[group],
   departures:incoming?[]:[{...group,assignedRooms:[room],occupiedUnits:1}],
   housekeeping:[{...room,roomBlocked:false,blockKnown:true,roomCondition:'dirty',...(incoming?
     {roomOccupied:false,occupancyState:'INCOMPLETE',occupancyBasis:'CONTRADICTORY'}:
     {roomOccupied:true,sourceRoomOccupied:false,occupancyState:'OCCUPIED',occupancyBasis:'CURRENT_IN_HOUSE'})}],
   mapUseHistory:{...today.mapUseHistory!,units:{[id]:last}},lastOccupiedAt:{[id]:'2026-12-04T17:00:00Z'},
   turnoverDay:{due:[],unblocked:[],blocked:[],overnight:[]},unfinishedReleases:{},
   activity:{...today.activity!,checkoutUnitIds:[],pendingArrivalUnits:incoming?1:0,pendingArrivalUnitIds:incoming?[id]:[],
     diagnostics:{inHouse:{...diagnostic},departures:{...diagnostic},arrivals:{...diagnostic}}}} as unknown as CloudbedsTodaySnapshot;
 const turnover=buildCloudbedsOperationsQueue(pms).turnover;
 expect(turnover).toMatchObject([{kind:'RECONCILE',readinessReason:incoming?'OCCUPANCY_CONFLICT':'DEPARTURE'}]);
 const f={today:pms,confirmedAt:asOf,current:true,workCurrent:true,holds:new Set<string>(),holdsKnown:true,roomHolds:new Set<string>(),
   turnover,work:{},requirementIds:new Map<string,string>(),unconfirmed:new Set<string>(),proofs:[],now:Date.parse(asOf)};
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Reception fixture',verifiedAt);
 db.latest.mockResolvedValue([receipt]);
 db.requirements.mockResolvedValue([{id:receipt.requirementId,sourceRef:receipt.sourceRef,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]);
 const saved={status:'VERIFIED',acceptance,verifier:'Reception fixture'};
 db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-04',{state:{[receipt.workId]:saved}}]]));
 const moveDates=new Map<string,string>();
 const check=async()=> (await carryPriorMapInspections(buildHouseInventoryMap(f),pms,turnover,f.unconfirmed,[],moveDates)).rooms.flatMap(r=>r.units).find(u=>u.unitId===id)!;
 const original=JSON.stringify([turnover,pms]);
 const u=await check();
 expect(u).toMatchObject({state:incoming?'INCOMING':'VACANT',occupancy:'VACANT',inspectedToday:false});
 expect(bedReviewReason(u)).toBeUndefined();
 expect(JSON.stringify([turnover,pms])).toBe(original);
 const unresolved=async()=>expect(['VACANT','INCOMING']).not.toContain((await check()).state);
 f.unconfirmed.add(id);await unresolved();
 moveDates.set(id,last.date);await unresolved();
 moveDates.set(id,'2026-10-18');
 expect((await check()).state).toBe(u.state);
 saved.verifier='Another verifier';await unresolved();saved.verifier=acceptance.verifiedBy;
 f.unconfirmed.clear();moveDates.clear();
 db.latest.mockResolvedValueOnce([]);await unresolved();
 f.holds.add(id);await unresolved();f.holds.clear();
 const a=pms.activity!,unit=pms.housekeeping[0];
 unit.roomBlocked=true;await unresolved();unit.roomBlocked=false;
 unit.sourceRoomOccupied=true;await unresolved();unit.sourceRoomOccupied=false;
 a.checkoutUnitIds=[id];await unresolved();a.checkoutUnitIds=[];
 a.diagnostics.inHouse.state='INCOMPLETE';await unresolved();a.diagnostics.inHouse.state='COMPLETE';
 a.inHouseUnitIds=[id];a.inHouseUnits=1;await unresolved();a.inHouseUnitIds=[];a.inHouseUnits=0;
 pms.turnoverDay!.unblocked=[id];await unresolved();pms.turnoverDay!.unblocked=[];
 turnover.push({...turnover[0],kind:'TURNOVER'});await unresolved();turnover.pop();
 pms.lastOccupiedAt![id]='2026-12-05T05:30:00Z';await unresolved();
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
it('retires only automatic move holds covered by a later full pass for the same unused bed',async()=>{
 const id='123-4',receipt=proof(id),verifier='Reception fixture';
 const old=caseRow({time:'2026-10-01T22:25:45Z',detail:'Cloudbeds assignment moved from Bed A to Bed B. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.'});
 const source={...today,lastOccupiedAt:{[id]:'2026-12-04T16:00:00Z'},housekeeping:[{roomID:id,roomName:'Bed 5',
   roomTypeID:null,roomTypeName:null,roomOccupied:false,roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false,roomCondition:'dirty'}],
   mapUseHistory:{...today.mapUseHistory!,units:{[id]:{date:'2026-12-04',stay:useTag(receipt.reservationId),segment:'segment'}}},
   activity:{...today.activity!,lateArrivalUnitIds:[id]}} as CloudbedsTodaySnapshot;
 const held:InventoryMapUnit={...unit(id,5),houseHold:true,state:'BLOCKED',reason:'House OS hold · assignment prohibited'};
 const original:InventoryMap={...map,rooms:[{roomId:'room-1',mappingUnknown:false,units:[held]}]};
 const history=JSON.stringify([old,original]);
 const check=(cases=[old],pms=source,view=original,tickets:Parameters<typeof carryPriorMapInspections>[4]=[],items:Parameters<typeof carryPriorMapInspections>[2]=[])=>
  carryPriorMapInspections(view,pms,items,new Set([id]),tickets,new Map([[id,'2026-09-20']]),cases);
 db.latest.mockResolvedValue([receipt]);
 db.requirements.mockResolvedValue([{id:receipt.requirementId,sourceRef:receipt.sourceRef,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]);
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),verifier,verifiedAt);
 const save=(who:string)=>db.documents.mockResolvedValue(new Map([['housekeeping-2026-12-04',{state:{
  [receipt.workId]:{status:'VERIFIED',acceptance,verifier:who}
 }}]]));
 save(verifier);
 const result=await check();
 expect(result.rooms[0].units[0]).toMatchObject({state:'INCOMING',houseHold:false,moveInspectionAt:verifiedAt});
 expect(JSON.stringify([old,original])).toBe(history);
 const now=Date.parse(asOf),passes=inspectedMoves(result,asOf,now);
 expect(passes.has(id)).toBe(true);
 expect(inspectedMoveCase(old,passes)).toBe(true);
 expect(inspectedMoves(result,asOf,now+300001).size).toBe(0);
 expect(inspectedMoves(result,verifiedAt,now).size).toBe(0);
 for(const other of [{time:verifiedAt},{time:asOf},{time:'invalid'},{roomId:'room-2'},{containment:true},{lifecycleVersion:1},{id:'manual'}]){
   const row={...old,...other};
   expect(inspectedMoveCase(row,passes)).toBe(false);
   expect(states(await check([old,row]))).toEqual(['BLOCKED']);
 }
 const vacant={...source,activity:{...source.activity!,lateArrivalUnitIds:[]}};
 expect(states(await check([old],vacant))).toEqual(['VACANT']);
 for(const changes of [{lastOccupiedAt:{[id]:asOf}},{lastOccupiedAt:{} as Record<string,string>},{asOf:verifiedAt},
    {activity:{...source.activity!,inHouseUnitIds:[id],inHouseUnits:1}},
    {completedMapUses:{[id]:{date:'2026-12-05',stay:'other',segment:'other'}}}]){
   expect(states(await check([old],{...source,...changes}))).toEqual(['BLOCKED']);
 }
 expect(states(await check([old],{...source,housekeeping:[{...source.housekeeping[0],doNotDisturb:true}]}))).toEqual(['INCOMING']);
 for(const change of [{roomOccupied:true},{roomBlocked:true},{sourceRoomOccupied:true},{refusedService:true},{blockKnown:false}]){
   expect(states(await check([old],{...source,housekeeping:[{...source.housekeeping[0],...change}]}))).toEqual(['BLOCKED']);
 }
 expect(states(await check([old],source,{...original,rooms:[{...original.rooms[0],houseHold:true}]}))).toEqual(['BLOCKED']);
 expect(states(await check([old],source,original,[{sourceWorkId:receipt.workId,defectImpact:'BLOCKING',status:'OPEN'} as never]))).toEqual(['BLOCKED']);
 expect(states(await check([old],source,original,[],[{roomID:id} as never]))).toEqual(['BLOCKED']);
 save('Other');expect(states(await check())).toEqual(['BLOCKED']);
 save(verifier);db.requirements.mockResolvedValue([]);expect(states(await check())).toEqual(['BLOCKED']);
});
it('uses the inspected move out after a different checkout on the same day without changing either record',async()=>{
 const id='123-4',day='2026-12-04',reservationId='NEXT',verifier='Reception fixture';
 const bed={roomID:id,roomName:'23 - bed 5'},other={roomID:'123-5',roomName:'23 - bed 6'};
 const move:RoomMoveEvent={id:'move-out',operatingDate:day,reservationID:reservationId,guestName:'Fixture',
   fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',fromUnits:[bed],toUnits:[other],removedUnits:[bed],addedUnits:[other],detectedAt:day+'T14:55:27Z'};
 const arrival:RoomMoveEvent={...move,id:'move-in',fromUnits:[other],toUnits:[bed],removedUnits:[other],addedUnits:[bed],detectedAt:day+'T14:45:28Z'};
 const receipt={...proof(id),reservationId,roomMoveId:move.id,sourceRef:proof(id).workId+':move:'+move.id};
 const hold=caseRow({id:'FD-AUTO-MOVE-NEXT-'+id+'-'+day,roomId:'room-23',reservationID:reservationId,time:day+'T14:55:43Z',
   detail:'Cloudbeds assignment moved from 23 - bed 5 to 23 - bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.'});
 const last={date:day,stay:useTag('EARLIER'),segment:'earlier-checkout'};
 const pms={...today,lastOccupiedAt:{[id]:day+'T14:50:28Z'},mapUseHistory:{...today.mapUseHistory!,units:{[id]:last}},
   housekeeping:[{...bed,roomOccupied:false,roomBlocked:false,roomCondition:'dirty',occupancyState:'VACANT',
     roomTypeID:null,roomTypeName:null,doNotDisturb:false,refusedService:false,vacantPickup:false}]} as CloudbedsTodaySnapshot;
 const held:InventoryMapUnit={...unit(id,5),state:'BLOCKED',houseHold:true};
 const view:InventoryMap={...map,rooms:[{roomId:'room-23',mappingUnknown:false,units:[held]}]};
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),verifier,verifiedAt);
 const moves=[arrival,move];
 db.moves.mockResolvedValue({state:{version:1,moves}});
 db.latest.mockResolvedValue([receipt]);
 db.documents.mockResolvedValue(new Map([['housekeeping-'+day,{state:{[receipt.workId]:{status:'VERIFIED',acceptance,verifier}}}]]));
 db.requirements.mockResolvedValue([{id:receipt.requirementId,sourceRef:receipt.sourceRef,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]);
 const before=JSON.stringify([pms,hold,view,moves,receipt]);
 const project=(source=pms,cases=[hold])=>carryPriorMapInspections(view,source,[],new Set([id]),[],new Map([[id,'2026-09-02']]),cases);
 const result=await project();
 expect(result.rooms[0].units[0]).toMatchObject({state:'VACANT',houseHold:false,moveInspectionAt:verifiedAt});
 expect(inspectedMoveCase(hold,inspectedMoves(result,asOf,Date.parse(asOf)))).toBe(true);
 expect(JSON.stringify([pms,hold,view,moves,receipt])).toBe(before);
 expect(states(await project({...pms,activity:{...pms.activity!,lateArrivalUnitIds:[id]}}))).toEqual(['INCOMING']);
 expect(states(await project(pms,[hold,{...hold,id:'manual'}]))).toEqual(['BLOCKED']);
 expect(states(await project({...pms,housekeeping:[{...pms.housekeeping[0],roomBlocked:true}]}))).toEqual(['BLOCKED']);
 const covers=(changes:Partial<MapInspectionProof>={},ledger=moves,source=pms,use:UnitUse=last)=>
   priorInspectionCoversUse({...receipt,...changes},source,{[id]:use},ledger);
 expect(covers({roomMoveId:null,sourceRef:receipt.workId})).toBe(false);
 expect(covers({sourceRef:'other'})).toBe(false);
 expect(covers({reservationId:'unrelated'})).toBe(false);
 expect(covers({verifiedAt:move.detectedAt})).toBe(false);
 expect(covers({},[arrival])).toBe(false);
 expect(covers({},[{...move,toUnits:[bed]}])).toBe(false);
 expect(covers({},[{...move,fromUnits:[other]}])).toBe(false);
 expect(covers({},[{...move,removedUnits:[other]}])).toBe(false);
 expect(covers({},[{...move,operatingDate:'2026-12-03'}])).toBe(false);
 expect(covers({},[move,{...arrival,detectedAt:day+'T15:15:00Z'}])).toBe(false);
 expect(covers({},moves,{...pms,lastOccupiedAt:{[id]:day+'T15:10:00Z'}})).toBe(false);
 expect(covers({},moves,{...pms,lastOccupiedAt:{}})).toBe(false);
 expect(covers({},moves,pms,{...last,stay:null,segment:null})).toBe(false);
 expect(covers({},moves,pms,{...last,date:'2026-12-05'})).toBe(false);

 // The move happened first. A different checkout left the bed vacant for the
 // morning sheet, then Reception signed off against the original move work ID.
 const checkout={...pms,lastOccupiedAt:{[id]:day+'T16:30:00Z'},turnoverDay:{due:[],overnight:[],blocked:[],unblocked:[]}};
 const sheet={date:day,capturedAt:day+'T17:34:00Z',unitIds:[id],beds:[bed.roomName],review:[],condition:[],partial:true};
 const documents=await db.documents();
 const saveSheet=(value:unknown)=>documents.set('front-desk-turnover-sheet-'+day,{state:value});
 expect(states(await project(checkout))).toEqual(['BLOCKED']);
 for(const change of [{date:'2026-12-03'},{unitIds:['other']},{unitIds:[id,id],beds:['a','b']},{beds:[]},
   {review:[{unitId:id}]},{condition:[{unitId:id}]},{capturedAt:day+'T16:25:00Z'},{capturedAt:verifiedAt}]){
   saveSheet({...sheet,...change});
   expect(states(await project(checkout))).toEqual(['BLOCKED']);
 }
 saveSheet(sheet);
 expect(states(await project(checkout))).toEqual(['VACANT']);
 expect(states(await project({...checkout,activity:{...checkout.activity!,lateArrivalUnitIds:[id]}}))).toEqual(['INCOMING']);
 expect(states(await project({...checkout,lastOccupiedAt:{[id]:day+'T18:00:00Z'}}))).toEqual(['BLOCKED']);
 expect(states(await project({...checkout,lastOccupiedAt:{[id]:day+'T21:00:00Z'}}))).toEqual(['BLOCKED']);
 expect(states(await project({...checkout,turnoverDay:{...checkout.turnoverDay,unblocked:[id]}}))).toEqual(['BLOCKED']);
 expect(states(await project(checkout,[hold,{...hold,id:'manual'}]))).toEqual(['BLOCKED']);
 const vacant={...map,rooms:[{roomId:'room-23',mappingUnknown:false,units:[unit(id,5)]}]};
 const read=()=>carryPriorMapInspections(vacant,checkout,[],new Set(),[]);
 expect(states(await read())).toEqual(['VACANT']);
 db.requirements.mockResolvedValue([]);
 expect(states(await read())).toEqual(['UNKNOWN']);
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
