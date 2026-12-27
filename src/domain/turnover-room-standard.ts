import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {CloudbedsWorkItem} from "./cloudbeds-work";
import {DORM_STANDARD,PRIVATE_ROOM_STANDARD, TURNOVER_VERIFIED_READY_STANDARD, type TurnoverStandard} from "./turnover-acceptance";

// Use the shared queue mapping on both sides. Never take the standard from the POST body.
export function inspectionRoom(item: Pick<CloudbedsWorkItem, "houseRoomId" | "roomID" | "roomName">) {
 const roomId = item.houseRoomId ?? mapCloudbedsUnit(item.roomID ?? "", item.roomName ?? "").houseRoomId;
 return apapacho.rooms.find(candidate => candidate.id === roomId);
}
export function turnoverStandardFor(item:Parameters<typeof inspectionRoom>[0]):TurnoverStandard{
 const room=inspectionRoom(item);
 if(room?.kind==="DORM")return DORM_STANDARD;
 return room?.kind === "PRIVATE" ? PRIVATE_ROOM_STANDARD : TURNOVER_VERIFIED_READY_STANDARD;
}
