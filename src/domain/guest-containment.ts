import type {GuestCase,RoomOperatingControl,RoomState} from "@/domain/types";

export interface GuestContainmentRoomUpdate{
  roomId:string;
  status:RoomState;
  control:RoomOperatingControl;
}

/**
 * Containment is a truth-state transition, not a task-completion shortcut.
 * The guest case records the suspected condition; the affected room is held
 * immediately while the published Standard governs the work and reopening.
 */
export function guestContainmentRoomUpdate(guestCase:GuestCase,actor:string):GuestContainmentRoomUpdate|null{
  if(guestCase.category!=="Bed Bugs"||!guestCase.containment||!guestCase.roomId)return null;
  const status:RoomState="BED_BUG_CONTAINMENT";
  const reason=`Suspected bed bugs · guest case ${guestCase.id} · room held pending management verification`;
  return{roomId:guestCase.roomId,status,control:{status,reason,actor,changedAt:guestCase.time}};
}
