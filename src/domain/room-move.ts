import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

export type RoomAssignmentPhase="PENDING_ARRIVAL"|"IN_HOUSE";
export type RoomAssignment={reservationID:string;guestName:string;phase:RoomAssignmentPhase;units:{roomID:string;roomName:string}[];observedAt:string;};
export type RoomMoveEvent={id:string;operatingDate:string;reservationID:string;guestName:string;fromPhase:RoomAssignmentPhase;toPhase:RoomAssignmentPhase;fromUnits:{roomID:string;roomName:string}[];toUnits:{roomID:string;roomName:string}[];removedUnits:{roomID:string;roomName:string}[];addedUnits:{roomID:string;roomName:string}[];detectedAt:string;};
export type RoomMoveLedger={version:1;assignments:Record<string,RoomAssignment>;moves:RoomMoveEvent[];lastSnapshotAt?:string;};

const unitSort=(a:{roomID:string},b:{roomID:string})=>a.roomID.localeCompare(b.roomID);
const uniqueUnits=(stay:CloudbedsStay)=>{const seen=new Set<string>();return(stay.assignedRooms||[]).filter(unit=>unit.roomID&&!seen.has(unit.roomID)&&Boolean(seen.add(unit.roomID))).map(unit=>({roomID:unit.roomID,roomName:unit.roomName||unit.roomID})).sort(unitSort);};
const fingerprint=(units:{roomID:string}[])=>units.map(unit=>unit.roomID).sort().join("|");
const moveId=(operatingDate:string,reservationID:string,fromUnits:{roomID:string}[],toUnits:{roomID:string}[],observedAt:string)=>`room-move:${operatingDate}:${reservationID}:${fingerprint(fromUnits)}>${fingerprint(toUnits)}:${observedAt}`;
const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;

function currentStayAssignments(snapshot:CloudbedsTodaySnapshot){
 const map=new Map<string,RoomAssignment>();
 const observedAt=snapshot.asOf||new Date().toISOString();
 const pending=snapshot.arrivals.filter(stay=>!["checked_in","checked_out"].includes(stay.status.toLowerCase()));
 const add=(stay:CloudbedsStay,phase:RoomAssignmentPhase)=>{const units=uniqueUnits(stay);if(!units.length)return;map.set(stay.reservationID,{reservationID:stay.reservationID,guestName:stay.guestName,phase,units,observedAt});};
 for(const stay of pending)add(stay,"PENDING_ARRIVAL");
 for(const stay of snapshot.inHouse.filter(stay=>stay.status.toLowerCase()==="checked_in"))add(stay,"IN_HOUSE");
 return Object.fromEntries(map);
}

export function emptyRoomMoveLedger():RoomMoveLedger{return{version:1,assignments:{},moves:[]};}
export function normalizeRoomMoveLedger(value:unknown):RoomMoveLedger{
 const row=record(value);if(!row||row.version!==1)return emptyRoomMoveLedger();
 const assignments:Record<string,RoomAssignment>={};
 const sourceAssignments=record(row.assignments)||{};
 for(const [reservationID,candidate] of Object.entries(sourceAssignments)){
  const entry=record(candidate);if(!entry)continue;
  const phase=entry.phase==="PENDING_ARRIVAL"||entry.phase==="IN_HOUSE"?entry.phase:null;
  const guestName=typeof entry.guestName==="string"&&entry.guestName.trim()?entry.guestName.trim():null;
  const observedAt=typeof entry.observedAt==="string"&&entry.observedAt.trim()?entry.observedAt.trim():null;
  const units=Array.isArray(entry.units)?entry.units.map(record).filter(Boolean).map(unit=>({roomID:typeof unit!.roomID==="string"?unit!.roomID.trim():"",roomName:typeof unit!.roomName==="string"&&unit!.roomName.trim()?unit!.roomName.trim():typeof unit!.roomID==="string"?unit!.roomID.trim():""})).filter(unit=>unit.roomID).sort(unitSort):[];
  if(phase&&guestName&&observedAt&&units.length)assignments[reservationID]={reservationID,guestName,phase,units,observedAt};
 }
 const moves=Array.isArray(row.moves)?row.moves.filter((candidate):candidate is RoomMoveEvent=>Boolean(record(candidate)&&typeof (candidate as RoomMoveEvent).id==="string"&&typeof (candidate as RoomMoveEvent).reservationID==="string"&&typeof (candidate as RoomMoveEvent).detectedAt==="string")):[];
 return{version:1,assignments,moves:moves.slice(-300),lastSnapshotAt:typeof row.lastSnapshotAt==="string"?row.lastSnapshotAt:undefined};
}

export function reconcileRoomMoveLedger(previousValue:unknown,snapshot:CloudbedsTodaySnapshot,detectedAt=snapshot.asOf||new Date().toISOString()):RoomMoveLedger{
 const previous=normalizeRoomMoveLedger(previousValue);
 const sourceTime=Date.parse(snapshot.asOf);
 const previousTimes=[previous.lastSnapshotAt,...Object.values(previous.assignments).map(row=>row.observedAt)].map(value=>value?Date.parse(value):NaN).filter(Number.isFinite);
 // Replayed, malformed or older observations cannot rewrite a newer baseline.
 if(!Number.isFinite(sourceTime)||(previousTimes.length&&sourceTime<=Math.max(...previousTimes)))return previous;
 const current=currentStayAssignments(snapshot),known=new Set(previous.moves.map(move=>move.id)),moves=[...previous.moves];
 for(const [reservationID,next] of Object.entries(current)){
  const prior=previous.assignments[reservationID];if(!prior||!prior.units.length||!next.units.length)continue;
  if(fingerprint(prior.units)===fingerprint(next.units))continue;
  const id=moveId(snapshot.date,reservationID,prior.units,next.units,snapshot.asOf);if(known.has(id))continue;
  const nextIds=new Set(next.units.map(unit=>unit.roomID)),priorIds=new Set(prior.units.map(unit=>unit.roomID));
  moves.push({id,operatingDate:snapshot.date,reservationID,guestName:next.guestName||prior.guestName,fromPhase:prior.phase,toPhase:next.phase,fromUnits:prior.units,toUnits:next.units,removedUnits:prior.units.filter(unit=>!nextIds.has(unit.roomID)),addedUnits:next.units.filter(unit=>!priorIds.has(unit.roomID)),detectedAt});known.add(id);
 }
 // Only the latest complete current snapshot is eligible as the next comparison
 // baseline. If Cloudbeds omits a reservation/assignment for one refresh, House OS
 // deliberately forgets that comparison point rather than bridging across unknown
 // source truth and inventing a later room move.
 return{version:1,assignments:current,moves:moves.slice(-300),lastSnapshotAt:snapshot.asOf};
}

export function roomMovesForOperatingDate(value:unknown,operatingDate:string){return normalizeRoomMoveLedger(value).moves.filter(move=>move.operatingDate===operatingDate);}
export function physicalInHouseRoomMove(move:RoomMoveEvent){return move.fromPhase==="IN_HOUSE"&&move.toPhase==="IN_HOUSE"&&move.removedUnits.length>0&&move.addedUnits.length>0;}
export function roomMovePreviousUnitIds(move:RoomMoveEvent){return move.fromUnits.map(unit=>unit.roomID);}
