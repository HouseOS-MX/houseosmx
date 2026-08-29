import { apapacho, apapachoTaskTemplates, fridayParty } from "@/config/properties/apapacho";
import type { RuntimeState } from "@/domain/types";

const roomStates = Object.fromEntries(apapacho.rooms.map((room, index) => [
  room.id,
  index === 22 ? "AT_RISK" : index === 14 ? "INSPECTION_DUE" : index < 8 ? "OCCUPIED" : "READY",
])) as RuntimeState["rooms"];

export const seedRuntime: RuntimeState = {
  role: "General Manager",
  simulation: {
    minute: 7 * 60,
    playing: false,
    scenario: "NORMAL",
    occupiedBeds: 105,
    turnoverUnits: 27,
    cleaningRequiredHours: 21.5,
    cleaningAvailableHours: 24,
    generatedPlan: false,
    populatedChecklists: false,
  },
  rooms: roomStates,
  tasks: [
    {
      ...apapachoTaskTemplates[0],
      id: "task-turnover-23",
      title: "Room 23 turnover",
      status: "SUBMITTED",
      owner: "Cleaning Team",
      verifier: "Volunteer / Reception",
      dueAt: "13:50",
      evidence: ["room-23-photo.jpg"],
    },
    {
      ...apapachoTaskTemplates[1],
      id: "task-speaker",
      status: "IN_PROGRESS",
      owner: "Jorge",
      verifier: "Maintenance Lead",
      dueAt: "17:30",
    },
  ],
  eventItems: fridayParty.items,
  cashRequests: [
    {
      id: "CR-018",
      requestor: "Jorge",
      purpose: "Emergency plumbing supplies",
      amountRequested: 1500,
      cashReleased: 1500,
      receipts: 1120,
      cashReturned: 300,
      status: "SPENT",
      category: { level1: "Operations", level2: "Maintenance_Repairs", level3: "Minor Plumbing Repairs" },
      source: "PETTY_CASH",
      dueAt: "Today 18:00",
    },
  ],
  cashSources: {
    RECEPTION_DRAWER: 6700,
    BAR_DRAWER: 19100,
    PETTY_CASH: 6420,
  },
};
