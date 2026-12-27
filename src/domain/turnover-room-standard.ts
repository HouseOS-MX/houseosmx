import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {CloudbedsWorkItem} from "./cloudbeds-work";
import {PRIVATE_ROOM_STANDARD} from "./private-room-inspection";
import {TURNOVER_VERIFIED_READY_STANDARD, type TurnoverStandard} from "./turnover-acceptance";

// Use the shared queue mapping on both sides. Never take the standard from the POST body.
export function turnoverStandardFor(item: Pick<CloudbedsWorkItem, "houseRoomId" | "roomID" | "roomName">):TurnoverStandard {
 const roomId = item.houseRoomId ?? mapCloudbedsUnit(item.roomID ?? "", item.roomName ?? "").houseRoomId;
 const room = apapacho.rooms.find(candidate => candidate.id === roomId);
 return room?.kind === "PRIVATE" ? PRIVATE_ROOM_STANDARD : TURNOVER_VERIFIED_READY_STANDARD;
}
