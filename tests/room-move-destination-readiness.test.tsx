import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import type {RoomMoveEvent} from '@/domain/room-move';
import {roomMoveBlockContext,roomMoveDestinationExceptions} from '@/domain/room-move-handoff';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {applyHousekeepingWorkAction} from '@/domain/housekeeping-workflow';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {turnoverUnitReadiness} from '@/domain/turnover-unit-map';
import {FrontDeskRoomMoveDestinations} from '@/components/FrontDeskRoomMoveDestinations';
const access=vi.hoisted(()=>({verification:'AUTHENTICATED',profile:{properties:['8335835769864192'],permissions:['FRONT_DESK_VIEW','GUEST_VIEW']} as any}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
const date='2026-12-01',at=date+'T21:00:00Z',moved=date+'T20:00:00Z',verified=date+'T19:30:00Z';
const old={roomID:'100-1',roomName:'02 - bed 1'},destination={roomID:'100-2',roomName:'04 - bed 2'};
const stay=(reservationID:string,status:string,unit:typeof old)=>({reservationID,status,guestName:'Synthetic '+reservationID,guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:unit.roomID,roomName:unit.roomName,assignedRooms:[unit],checkIn:date,checkOut:'2026-12-03',estimatedArrivalTime:null});
const move:RoomMoveEvent={id:`room-move:${date}:MOVE:100-1>100-2`,operatingDate:date,reservationID:'MOVE',guestName:'Synthetic MOVE',fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',fromUnits:[old],toUnits:[destination],removedUnits:[old],addedUnits:[destination],detectedAt:moved};
function snapshot(){return{ok:true,source:'cloudbeds',property:{id:'8335835769864192',name:'Synthetic'},date,asOf:at,counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:1,pendingDepartureUnits:0,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:1,bookedUnits:1,configuredBedCapacity:2,liveRoomUnits:2,occupancyPct:50,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[stay('OUT','checked_out',destination)],inHouse:[stay('MOVE','checked_in',destination)],rooms:[],housekeeping:[{...old,roomOccupied:false,roomBlocked:false,roomCondition:'dirty',occupancyState:'VACANT'},{...destination,roomOccupied:true,roomBlocked:false,roomCondition:'clean',occupancyState:'OCCUPIED'}]} as any;}
const criteria=TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id);
function fixture(){const source=snapshot(),queue={...buildCloudbedsOperationsQueue(source,{roomMoves:[move]}),sourceFreshness:'LIVE'},work:any={[`turnover-${date}-100-2`]:{status:'VERIFIED',evidence:[],verifier:'Synthetic Reception',acceptance:createTurnoverAcceptanceRecord(criteria,'Synthetic Reception',verified),updatedAt:verified,updatedBy:'Synthetic Reception'}};return{source,queue,work};}
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(at));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);access.verification='AUTHENTICATED';access.profile={properties:['8335835769864192'],permissions:['FRONT_DESK_VIEW','GUEST_VIEW']};});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
it('keeps one vacated-bed demand, reuses earlier destination acceptance and needs zero duplicate Reception steps',()=>{
 const {source,queue,work}=fixture(),before=JSON.stringify(source);
 expect(queue.turnover.filter(i=>i.roomID===old.roomID)).toHaveLength(1);expect(queue.roomMoveDestinations).toHaveLength(1);
 expect(roomMoveDestinationExceptions(queue,work,new Set())).toEqual([]);
 const item=queue.turnover.find(i=>i.roomID===old.roomID)!;
 let saved=effectiveCloudbedsWorkState(item,{...work[`turnover-${date}-100-2`],updatedAt:verified});expect(saved.status).toBe('OPEN');
 saved=applyHousekeepingWorkAction(saved,'START','Synthetic Cleaner',undefined,date+'T20:10:00Z');saved=applyHousekeepingWorkAction(saved,'SUBMIT','Synthetic Cleaner',undefined,date+'T20:20:00Z');
 expect(()=>applyHousekeepingWorkAction(saved,'VERIFY','Synthetic Cleaner',undefined,at,criteria)).toThrow('Independent');
 expect(()=>applyHousekeepingWorkAction(saved,'VERIFY','Synthetic Reception',undefined,at,criteria.slice(1))).toThrow();
 saved=applyHousekeepingWorkAction(saved,'VERIFY','Synthetic Reception',undefined,at,criteria);expect(saved.status).toBe('VERIFIED');
 expect(turnoverUnitReadiness(source.housekeeping[1],queue.turnover.find(i=>i.roomID===destination.roomID),work[`turnover-${date}-100-2`],queue).status).toBe('OCCUPIED');
 expect(JSON.stringify(source)).toBe(before);
});
it.each(['missing','incomplete-criteria','wrong-verifier','wrong-bed','later-demand','future-acceptance','unknown-work-clock','governance','hold','room-hold','stale','wrong-property'])('shows %s as a concrete exception without requesting a duplicate move or changing work',kind=>{
 const {queue,work}=fixture(),id=`turnover-${date}-100-2`;const blocked=new Set<string>(),controls:any={};
 if(kind==='missing')delete work[id];if(kind==='incomplete-criteria')work[id].acceptance.criteria=criteria.slice(1);
 if(kind==='wrong-verifier')work[id].verifier='Different';if(kind==='wrong-bed')queue.roomMoveDestinations![0].houseRoomId='room-3';
 if(kind==='later-demand')queue.roomMoveDestinations![0].latestVacatedAt=date+'T20:30:00Z';
 if(kind==='future-acceptance')work[id].acceptance.verifiedAt=date+'T22:00:00Z';if(kind==='unknown-work-clock')delete work[id].updatedAt;
 if(kind==='governance')queue.turnoverGovernance={issues:[{workId:id,reason:'SOURCE_UNAVAILABLE'}]} as any;
 if(kind==='hold')blocked.add(destination.roomID);if(kind==='room-hold')controls['room-4']={status:'SPECIAL_HOLD'};
 if(kind==='stale')queue.asOf=date+'T20:00:00Z';if(kind==='wrong-property')queue.property.id='OTHER';
 const before=JSON.stringify({queue,work});expect(roomMoveDestinationExceptions(queue,work,blocked,controls)).toHaveLength(1);expect(JSON.stringify({queue,work})).toBe(before);
});
it.each(['conflict','unmapped','unknown-occupancy','still-in-house-different-unit'])('keeps %s destination source uncertainty visible',kind=>{
 const source=snapshot();if(kind==='conflict')source.inHouse.push(stay('OTHER','checked_in',destination));
 if(kind==='unmapped')move.addedUnits=[{roomID:'unknown',roomName:'Unknown'}];
 if(kind==='unknown-occupancy')source.housekeeping[1].occupancyState='INCOMPLETE';
 if(kind==='still-in-house-different-unit')source.inHouse=[stay('MOVE','checked_in',old)];
 try{const queue={...buildCloudbedsOperationsQueue(source,{roomMoves:[move]}),sourceFreshness:'LIVE'};expect(roomMoveDestinationExceptions(queue,{},new Set())).toHaveLength(1);}finally{move.addedUnits=[destination];}
});
it('does not turn a departed guest or a pre-arrival reassignment into a current in-house move task',()=>{
 const source=snapshot();source.inHouse=[];expect(buildCloudbedsOperationsQueue(source,{roomMoves:[move]}).roomMoveDestinations).toEqual([]);
 expect(buildCloudbedsOperationsQueue(snapshot(),{roomMoves:[{...move,fromPhase:'PENDING_ARRIVAL'}]}).roomMoveDestinations).toEqual([]);
});
it('shows only read-only exception details to the authorized current guest role',async()=>{
 const {queue}=fixture();await act(async()=>{view=create(<FrontDeskRoomMoveDestinations queue={queue} work={{}} current blocked={new Set()} roomControls={{}}/>)});
 expect(view!.root.findAllByType('button')).toHaveLength(0);expect(view!.root.findAllByType('input')).toHaveLength(0);expect(JSON.stringify(view!.toJSON())).toContain('not a physical handover');
});
it.each(['no-guests','wrong-property','unverified'])('does not expose destination guest details to %s',async kind=>{
 const {queue}=fixture();if(kind==='no-guests')access.profile.permissions=['FRONT_DESK_VIEW'];if(kind==='wrong-property')access.profile.properties=['OTHER'];if(kind==='unverified')access.verification='VERIFICATION_UNAVAILABLE';
 await act(async()=>{view=create(<FrontDeskRoomMoveDestinations queue={queue} work={{}} current blocked={new Set()} roomControls={{}}/>)});expect(view!.toJSON()).toBeNull();
});

it.each([undefined,null,{},[null],[{unitId:'100-1'}]])('does not turn malformed/missing destination evidence %j into confirmed empty',value=>{const {queue,work}=fixture();expect(roomMoveDestinationExceptions({...queue,roomMoveDestinations:value as any},work,new Set())).toBeNull();});
it('does not ask for a new inspection because the automatic observation was materialized after an already verified destination',()=>{const {queue,work}=fixture();const row:any={id:'FD-AUTO-MOVE-OLD-100-2-2026-11-30',reservationID:'OLD',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic old',time:date+'T20:30:00Z',severity:'medium',detail:'Cloudbeds assignment moved from Room 04 Bed 2 to Room 02 Bed 1. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-4',location:'Room 04 · Bed 2',blockedUnitIds:['100-2'],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'};expect(openBedBlockUnitIds([row],roomMoveBlockContext(queue,work)).size).toBe(0);expect(openBedBlockUnitIds([{...row,time:date+'T22:00:00Z'}],roomMoveBlockContext(queue,work)).has('100-2')).toBe(true);});
