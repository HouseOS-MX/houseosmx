import {apapacho} from "@/config/properties/apapacho";

// Exact Cloudbeds Room Type labels verified 2026-10-01. The dormant Aquamelon
// type remains PRIVATE; volunteer accommodation is excluded. New sellable types
// must be classified here, without weighting by room size.
export const cloudbedsAccommodationTypeGroups={
 DORM:["4 bed dorm","6 bed dorm","8 bed dorm"],
 PRIVATE:["1 PR el aqua melon f1","Double Bed Private Ensuite","Superior Double Bed Private Ensuite"],
} as const;

export type CloudbedsMappingConfidence="EXACT_ID"|"EXACT_LABEL"|"UNMAPPED";
export type CloudbedsUnitMapping={
  cloudbedsRoomID:string;
  cloudbedsRoomName:string;
  houseRoomId:string|null;
  houseRoomNumber:number|null;
  houseRoomName:string|null;
  floor:number|null;
  turnoverRouteOrder:number|null;
  bedNumber:number|null;
  confidence:CloudbedsMappingConfidence;
};

// Stable Cloudbeds room IDs can be pinned here if a unit label is ever renamed.
// The current Apapacho Cloudbeds naming convention starts each physical unit with
// its House OS room number (for example "24 - bed 1"), so exact label parsing is
// deterministic and does not rely on fuzzy room-name matching.
export const cloudbedsUnitOverrides:Record<string,{houseRoomId:string;bedNumber?:number}>={};

const roomById=new Map(apapacho.rooms.map(room=>[room.id,room]));
const roomByNumber=new Map(apapacho.rooms.map(room=>[Number(room.id.replace("room-","")),room]));

function numberFromLabel(label:string){
  const match=label.trim().match(/^(?:room\s*)?0?(\d{1,2})(?:\s*[-–—:|]|\s+)/i);
  if(!match)return null;
  const value=Number(match[1]);
  return Number.isFinite(value)?value:null;
}

function bedFromLabel(label:string){
  const match=label.match(/\bbed\s*0?(\d{1,2})\b/i);
  if(!match)return null;
  const value=Number(match[1]);
  return Number.isFinite(value)?value:null;
}

export function mapCloudbedsUnit(cloudbedsRoomID:string,cloudbedsRoomName:string):CloudbedsUnitMapping{
  const override=cloudbedsUnitOverrides[cloudbedsRoomID];
  if(override){
    const room=roomById.get(override.houseRoomId);
    if(room)return{cloudbedsRoomID,cloudbedsRoomName,houseRoomId:room.id,houseRoomNumber:Number(room.id.replace("room-","")),houseRoomName:room.name,floor:room.floor,turnoverRouteOrder:room.turnoverRouteOrder??null,bedNumber:override.bedNumber??bedFromLabel(cloudbedsRoomName),confidence:"EXACT_ID"};
  }
  const roomNumber=numberFromLabel(cloudbedsRoomName);
  const room=roomNumber!==null?roomByNumber.get(roomNumber):undefined;
  if(room)return{cloudbedsRoomID,cloudbedsRoomName,houseRoomId:room.id,houseRoomNumber:roomNumber,houseRoomName:room.name,floor:room.floor,turnoverRouteOrder:room.turnoverRouteOrder??null,bedNumber:bedFromLabel(cloudbedsRoomName),confidence:"EXACT_LABEL"};
  return{cloudbedsRoomID,cloudbedsRoomName,houseRoomId:null,houseRoomNumber:null,houseRoomName:null,floor:null,turnoverRouteOrder:null,bedNumber:bedFromLabel(cloudbedsRoomName),confidence:"UNMAPPED"};
}
