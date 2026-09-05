import {apapacho} from "@/config/properties/apapacho";
import {operatingDateFor} from "@/domain/operating-day";
import type {RuntimeState} from "@/domain/types";

// Compatibility state only. Production pages must use connected sources or
// explicit user-created records and must never present this baseline as truth.
const roomStates=Object.fromEntries(apapacho.rooms.map(room=>[room.id,"UNKNOWN"])) as RuntimeState["rooms"];

export const seedRuntime:RuntimeState={
  role:"General Manager",
  operatingDate:operatingDateFor(),
  publishedRoster:null,
  simulation:{minute:0,playing:false,scenario:"NORMAL",occupiedBeds:0,turnoverUnits:0,cleaningRequiredHours:0,cleaningAvailableHours:0,generatedPlan:false,populatedChecklists:false},
  rooms:roomStates,
  roomControls:{},
  simulationRoomSignals:{},
  eventControls:{},
  simulationEventSignals:{},
  exceptions:[],
  tasks:[],
  eventItems:[],
  eventPreflight:{},
  cashRequests:[],
  cashSources:{RECEPTION_DRAWER:null,BAR_DRAWER:null,PETTY_CASH:null},
  payments:[],
  guestCases:[],
  auditTrail:[],
  handovers:[],
  standardAudits:[],
};