import {describe,expect,it} from "vitest";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {emptyRoomMoveLedger,physicalInHouseRoomMove,reconcileRoomMoveLedger,type RoomMoveEvent} from "@/domain/room-move";
import type {Requirement} from "@/domain/requirement";
import {buildCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {cloudbedsActivity} from "@/domain/cloudbeds-activity";
import {verificationBedList, trainingTurnoverLabel, trainingContextForQueue} from "@/domain/turnover-training";
import {requirementSupersededByRoomMove,staleRoomMoveSourceRefs} from "@/server/room-move-requirements";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const unit=(roomID:string,roomName:string)=>({roomID,roomName});
const stay=(reservationID:string,phase:"confirmed"|"checked_in",roomID:string,roomName:string):CloudbedsStay=>({reservationID,guestName:"Move Guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID,roomName,assignedRooms:[unit(roomID,roomName)],status:phase,checkIn:"2026-09-05",checkOut:"2026-09-07",estimatedArrivalTime:null});
const snapshot=(input:{arrivals?:CloudbedsStay[];inHouse?:CloudbedsStay[];asOf:string}):CloudbedsTodaySnapshot=>({ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-09-05",asOf:input.asOf,counts:{arrivals:input.arrivals?.length||0,departures:0,arrivalUnits:input.arrivals?.length||0,pendingArrivalUnits:input.arrivals?.length||0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:input.inHouse?.length||0,inHouseGuests:input.inHouse?.length||0,occupiedUnits:input.inHouse?.length||0,availableUnits:122,bookedUnits:0,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:input.arrivals||[],departures:[],inHouse:input.inHouse||[],rooms:[],housekeeping:[]});

const move:RoomMoveEvent={id:"room-move:2026-09-05:MOVE-1:old>new",operatingDate:"2026-09-05",reservationID:"MOVE-1",guestName:"Move Guest",fromPhase:"IN_HOUSE",toPhase:"IN_HOUSE",fromUnits:[unit("old","24 - bed 1")],toUnits:[unit("new","24 - bed 2")],removedUnits:[unit("old","24 - bed 1")],addedUnits:[unit("new","24 - bed 2")],detectedAt:"2026-09-05T18:00:00.000Z"};
const requirement=(sourceRef:string):Requirement=>({id:`req-${sourceRef}`,key:`key-${sourceRef}`,propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef,subjectType:"ROOM",subjectId:"room-24",observation:"old demand",requiredOutcome:"ready",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T16:00:00.000Z",updatedAt:"2026-09-05T16:00:00.000Z"});

describe("W3.8 room-move invalidation",()=>{
 it("hands only the confirmed vacated move bed to inspection after the checkout cutoff",()=>{
  const date="2026-12-05", at=new Date(date+"T14:00:00-06:00");
  const source=snapshot({asOf:at.toISOString(),inHouse:[stay("MOVE-1","checked_in","new","24 - bed 2")]});
  source.date=date;
  const change={...move,operatingDate:date,detectedAt:at.toISOString()};
  source.housekeeping=[{roomID:"old",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomBlocked:false,occupancyState:"VACANT",roomCondition:"dirty",doNotDisturb:false,refusedService:false,vacantPickup:false}];
  source.activity={...cloudbedsActivity(date,[],[],[]),inHouseUnits:1,inHouseUnitIds:["new"]};
  const trainingPolicy={propertyId:source.property.id,enabled:true,available:true,revision:0};
  const queue=()=>({...buildCloudbedsOperationsQueue(source,{roomMoves:[change],trainingPolicy}),sourceFreshness:"LIVE"});
  const pending=()=>verificationBedList(queue(),{},new Set(),at);
  expect(pending().map(row=>row.roomID)).toEqual(["old"]);
  expect(trainingTurnoverLabel(pending()[0],{status:"OPEN",evidence:[]},trainingContextForQueue(queue()),at)).toBe("AWAITING_INSPECTION");
  expect(verificationBedList(queue(),{},new Set(["old"]),at)).toEqual([]);
  source.housekeeping[0].roomBlocked=true;expect(pending()).toEqual([]);
  source.housekeeping[0].roomBlocked=false;
  source.activity.inHouseUnitIds=["old"];expect(pending()).toEqual([]);
  source.activity.inHouseUnitIds=null;expect(pending()).toEqual([]);
  source.activity.inHouseUnitIds=["new"];source.housekeeping=[];expect(pending()).toEqual([]);
 });
 it("does not let a retained older move retire the newer canonical turnover, regardless of ledger order",()=>{
  const ref="turnover-2026-09-05-old:move:NEWER",current:CloudbedsWorkItem={id:"turnover-2026-09-05-old",kind:"TURNOVER",reservationID:"MOVE-1",guestName:"Synthetic",roomID:"old",roomName:"24 - bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready",evidence:"Move",roomMoveId:"NEWER",requirementSourceRef:ref};
  const row={...requirement(ref),createdAt:"2026-09-05T19:00:00.000Z"};
  const newer={...move,id:"NEWER",detectedAt:"2026-09-05T19:00:00.000Z"};
  for(const moves of [[move,newer],[newer,move]])expect(moves.some(m=>requirementSupersededByRoomMove(row,m,[current]))).toBe(false);
  expect(requirementSupersededByRoomMove(row,move,[])).toBe(false);
  expect(requirementSupersededByRoomMove(requirement("turnover-2026-09-05-old"),newer,[current])).toBe(true);
 });
 it("detects a confirmed in-house physical move only after a prior assignment is known",()=>{
  const oldSnapshot=snapshot({inHouse:[stay("MOVE-1","checked_in","old","24 - bed 1")],asOf:"2026-09-05T17:00:00.000Z"});
  const baseline=reconcileRoomMoveLedger(emptyRoomMoveLedger(),oldSnapshot);
  expect(baseline.moves).toHaveLength(0);
  const newSnapshot=snapshot({inHouse:[stay("MOVE-1","checked_in","new","24 - bed 2")],asOf:"2026-09-05T18:00:00.000Z"});
  const next=reconcileRoomMoveLedger(baseline,newSnapshot);
  expect(next.moves).toHaveLength(1);
  expect(next.moves[0].removedUnits.map(row=>row.roomID)).toEqual(["old"]);
  expect(next.moves[0].addedUnits.map(row=>row.roomID)).toEqual(["new"]);
  expect(physicalInHouseRoomMove(next.moves[0])).toBe(true);
  expect(reconcileRoomMoveLedger(next,newSnapshot).moves).toHaveLength(1);
 });

 it("does not infer a move across an unknown Cloudbeds assignment gap",()=>{
  const oldSnapshot=snapshot({inHouse:[stay("MOVE-1","checked_in","old","24 - bed 1")],asOf:"2026-09-05T17:00:00.000Z"});
  const baseline=reconcileRoomMoveLedger(emptyRoomMoveLedger(),oldSnapshot);
  const unknown=reconcileRoomMoveLedger(baseline,snapshot({asOf:"2026-09-05T17:30:00.000Z"}));
  expect(unknown.assignments["MOVE-1"]).toBeUndefined();
  const returned=reconcileRoomMoveLedger(unknown,snapshot({inHouse:[stay("MOVE-1","checked_in","new","24 - bed 2")],asOf:"2026-09-05T18:00:00.000Z"}));
  expect(returned.moves).toHaveLength(0);
 });

 it("treats a pre-arrival reassignment as stale-readiness invalidation, not proof that Cleaning is due",()=>{
  const first=reconcileRoomMoveLedger(emptyRoomMoveLedger(),snapshot({arrivals:[stay("MOVE-1","confirmed","old","24 - bed 1")],asOf:"2026-09-05T10:00:00.000Z"}));
  const second=reconcileRoomMoveLedger(first,snapshot({arrivals:[stay("MOVE-1","confirmed","new","24 - bed 2")],asOf:"2026-09-05T10:10:00.000Z"}));
  expect(second.moves).toHaveLength(1);
  expect(second.moves[0].fromPhase).toBe("PENDING_ARRIVAL");
  expect(physicalInHouseRoomMove(second.moves[0])).toBe(false);
  const queue=buildCloudbedsOperationsQueue(snapshot({arrivals:[stay("MOVE-1","confirmed","new","24 - bed 2")],asOf:"2026-09-05T10:10:00.000Z"}),{roomMoves:second.moves});
  expect(queue.turnover).toHaveLength(0);
  expect(queue.arrivalReadiness).toHaveLength(1);
  expect(queue.arrivalReadiness[0].roomID).toBe("new");
  expect(queue.arrivalReadiness[0].previousRoomIDs).toEqual(["old"]);
 });

 it("creates fresh turnover demand on the vacated physical unit after an in-house move while preserving the stable work id",()=>{
  const queue=buildCloudbedsOperationsQueue(snapshot({inHouse:[stay("MOVE-1","checked_in","new","24 - bed 2")],asOf:"2026-09-05T18:00:00.000Z"}),{roomMoves:[move]});
  const turnover=queue.turnover.find(row=>row.roomID==="old");
  expect(turnover).toBeTruthy();
  expect(turnover?.id).toBe("turnover-2026-09-05-old");
  expect(turnover?.readinessReason).toBe("ROOM_MOVE");
  expect(turnover?.roomMoveId).toBe(move.id);
  expect(turnover?.requirementSourceRef).toBe(`turnover-2026-09-05-old:move:${move.id}`);
  expect(turnover?.workReleased).toBe(true);
 });

 it("clears work and READY proof that predates the room-move demand cycle",()=>{
  const item:CloudbedsWorkItem={id:"turnover-2026-09-05-old",kind:"TURNOVER",readinessReason:"ROOM_MOVE",reservationID:"MOVE-1",guestName:"Move Guest",roomID:"old",roomName:"24 - bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"fresh turnover",evidence:"room move",assignmentChangedAt:"2026-09-05T18:00:00.000Z",roomMoveId:move.id};
  const stale:CloudbedsWorkState={status:"VERIFIED",evidence:[{id:"old-evidence",name:"old.jpg",path:null,contentType:null,size:null,uploadedAt:null,uploadedBy:null}],verifier:"Front Desk",updatedAt:"2026-09-05T17:00:00.000Z",updatedBy:"Front Desk"};
  const effective=effectiveCloudbedsWorkState(item,stale);
  expect(effective.status).toBe("OPEN");
  expect(effective.evidence).toEqual([]);
  expect(effective.verifier).toBeUndefined();
  expect(effective.updatedAt).toBe(item.assignmentChangedAt);
 });

 it("supersedes old arrival/stayover/turnover Requirements but never the new room-move cycle",()=>{
  const refs=staleRoomMoveSourceRefs(move);
  expect(refs.has("arrival-ready-2026-09-05-MOVE-1-old")).toBe(true);
  expect(refs.has("stayover:MOVE-1:old:2026-09-05")).toBe(true);
  const current:CloudbedsWorkItem={id:"turnover-2026-09-05-old",kind:"TURNOVER",readinessReason:"ROOM_MOVE",reservationID:"MOVE-1",guestName:"Move Guest",roomID:"old",roomName:"24 - bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"fresh turnover",evidence:"room move",roomMoveId:move.id,assignmentChangedAt:move.detectedAt,requirementSourceRef:`turnover-2026-09-05-old:move:${move.id}`};
  expect(requirementSupersededByRoomMove(requirement("turnover-2026-09-05-old"),move,[current])).toBe(true);
  expect(requirementSupersededByRoomMove(requirement(current.requirementSourceRef!),move,[current])).toBe(false);
 });
});
