import {cloudbedsRequirementSourceRef,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import {physicalInHouseRoomMove,type RoomMoveEvent} from "@/domain/room-move";
import type {Requirement} from "@/domain/requirement";
import {appendOperationalEvent,listRequirements,upsertRequirement} from "@/server/binding-store";

const PROPERTY_ID="8335835769864192";

export function staleRoomMoveSourceRefs(move:RoomMoveEvent){
 const refs=new Set<string>();
 for(const unit of move.removedUnits){
  refs.add(`arrival-ready-${move.operatingDate}-${move.reservationID}-${unit.roomID}`);
  refs.add(`stayover:${move.reservationID}:${unit.roomID}:${move.operatingDate}`);
 }
 return refs;
}

export function requirementSupersededByRoomMove(requirement:Requirement,move:RoomMoveEvent,currentItems:CloudbedsWorkItem[]){
 if(requirement.source!=="CLOUDBEDS")return false;
 // A historical move cannot supersede the currently selected demand cycle.
 if(currentItems.some(item=>cloudbedsRequirementSourceRef(item)===requirement.sourceRef))return false;
 if([...staleRoomMoveSourceRefs(move)].some(ref=>requirement.sourceRef===ref||requirement.sourceRef.startsWith(`${ref}:assignment:`)))return true;
 if(!physicalInHouseRoomMove(move))return false;
 for(const unit of move.removedUnits){
  const stableBase=`turnover-${move.operatingDate}-${unit.roomID}`;
  if(requirement.sourceRef!==stableBase&&!requirement.sourceRef.startsWith(`${stableBase}:move:`))continue;
  const current=currentItems.find(item=>item.kind==="TURNOVER"&&item.roomID===unit.roomID);
  if(!current)return true;
  return requirement.sourceRef!==cloudbedsRequirementSourceRef(current);
 }
 return false;
}

export async function supersedeRoomMoveRequirements(operatingDate:string,moves:RoomMoveEvent[],currentItems:CloudbedsWorkItem[]){
 const relevant=moves.filter(move=>move.operatingDate===operatingDate);
 if(!relevant.length)return[];
 const active=await listRequirements({propertyId:PROPERTY_ID,activeOnly:true,limit:1000});
 const allCurrent=active;
 const changed:Requirement[]=[];
 for(const requirement of active){
  const move=relevant.find(candidate=>requirementSupersededByRoomMove(requirement,candidate,currentItems));if(!move)continue;
  const successorSourceRefs=new Set<string>();
  for(const item of currentItems){
   if(item.roomMoveId===move.id)successorSourceRefs.add(cloudbedsRequirementSourceRef(item));
   if(item.reservationID===move.reservationID&&item.roomID&&move.addedUnits.some(unit=>unit.roomID===item.roomID))successorSourceRefs.add(cloudbedsRequirementSourceRef(item));
  }
  const successorIds=allCurrent.filter(row=>row.source==="CLOUDBEDS"&&successorSourceRefs.has(row.sourceRef)).map(row=>row.id);
  const next:Requirement={...requirement,status:"SUPERSEDED",relatedRequirementIds:[...new Set([...(requirement.relatedRequirementIds||[]),...successorIds])],updatedAt:new Date().toISOString()};
  const saved=await upsertRequirement(next);changed.push(saved);
  await appendOperationalEvent({propertyId:saved.propertyId,eventType:"REQUIREMENT_SUPERSEDED",source:"CLOUDBEDS",sourceRef:saved.sourceRef,entityType:saved.subjectType,entityId:saved.subjectId,requirementId:saved.id,personId:saved.assignedPersonId,actor:"SYSTEM · Cloudbeds room-move reconciliation",correlationId:saved.key,payload:{previousStatus:requirement.status,status:"SUPERSEDED",roomMoveId:move.id,reservationID:move.reservationID,fromUnits:move.fromUnits,toUnits:move.toUnits,successorRequirementIds:successorIds}});
 }
 return changed;
}
