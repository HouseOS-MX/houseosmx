import {apapacho} from "@/config/properties/apapacho";
import type {RuntimeState} from "@/domain/types";

// Compatibility state only. Production pages must use connected sources or
// explicit user-created records and must never present this baseline as truth.
const roomStates=Object.fromEntries(apapacho.rooms.map(room=>[room.id,"UNKNOWN"])) as RuntimeState["rooms"];

const propertyDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export const seedRuntime:RuntimeState={
  role:"General Manager",
  operatingDate:propertyDate(),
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
  cashSources:{RECEPTION_DRAWER:0,BAR_DRAWER:0,PETTY_CASH:0},
  payments:[],
  guestCases:[],
  auditTrail:[],
  handovers:[],
  standardAudits:[],
};
