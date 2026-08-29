import type { EventTemplate, PropertyConfig, TaskTemplate } from "@/domain/types";

export const apapacho: PropertyConfig = {
  id: "apapacho",
  name: "Apapacho",
  city: "Mexico City",
  country: "Mexico",
  bedCount: 122,
  privateRoomCount: 6,
  operatingRhythm: {
    checkout: "11:00",
    cleaningRelease: "11:20",
    inspection: "13:50",
    checkin: "14:00",
    quietHours: "23:00",
  },
  rooms: [
    [1, "Privada–El Aquamelon", 1, "PRIVATE"], [2, "El Backpacker", 1, "DORM"],
    [3, "Privada–México Mágico", 1, "PRIVATE"], [4, "El Wonderwall", 1, "DORM"],
    [5, "El Dorm", 1, "DORM"], [6, "El Popcorn", 1, "DORM"], [7, "El Sunburn", 1, "DORM"],
    [8, "El One Too Many", 1, "DORM"], [9, "La Karaoke Night", 1, "DORM"],
    [10, "El Backpacker", 2, "DORM"], [11, "La Volunteer Room", 2, "DORM"],
    [12, "El Wonderwall", 2, "DORM"], [13, "El Dorm", 2, "DORM"], [14, "El Popcorn", 2, "DORM"],
    [15, "El Sunburn", 2, "DORM"], [16, "El One Too Many", 2, "DORM"], [17, "La Karaoke Night", 2, "DORM"],
    [18, "Privada–La Salsa", 3, "PRIVATE"], [19, "El Backpacker", 3, "DORM"], [20, "El Cowboy", 3, "DORM"],
    [21, "El Wonderwall", 3, "DORM"], [22, "Privada–Party Forever", 3, "PRIVATE"], [23, "El Popcorn", 3, "DORM"],
    [24, "El Sunburn", 3, "DORM"], [25, "El One Too Many", 3, "DORM"],
    [26, "Privada–The Kissing Test", 3, "PRIVATE"], [27, "Privada–El Mezcal", 3, "PRIVATE"],
  ].map(([id, name, floor, kind]) => ({ id: `room-${id}`, name: String(name), floor: Number(floor), kind: kind as "PRIVATE" | "DORM" })),
};

export const apapachoTaskTemplates: TaskTemplate[] = [
  {
    id: "room-turnover",
    title: "Room turnover",
    role: "CLEANING",
    desiredOutcome: "Room meets preparation standard and is ready for independent inspection.",
    acceptanceCriteria: ["Bed and surfaces prepared", "Bathroom clean", "No guest belongings", "Required supplies present"],
    evidencePolicy: "PHOTO",
    verificationPolicy: "INDEPENDENT",
  },
  {
    id: "speaker-connection",
    title: "Restore physical speaker connection",
    role: "MAINTENANCE",
    desiredOutcome: "Music source plays reliably through house speakers via physical connection.",
    acceptanceCriteria: ["Correct cable and adapters installed", "Left/right audio works", "No hum", "Reconnect remains stable", "Normal volume"],
    evidencePolicy: "VIDEO",
    verificationPolicy: "FUNCTIONAL_LEAD",
  },
];

export const fridayParty: EventTemplate = {
  id: "friday-party",
  name: "Friday Party",
  day: "Friday",
  start: "20:00",
  objective: "Create a high-energy social night while protecting the rest of the house and maintaining operational control.",
  phases: ["Preflight", "Live Event", "Return to Baseline", "Debrief"],
  items: [
    { id: "team", title: "Event team confirmed", ownerRole: "MANAGER", state: "READY" },
    { id: "venue", title: "Rooftop venue ready", ownerRole: "BAR_MANAGER", state: "READY" },
    { id: "sound", title: "Sound path functional", ownerRole: "MAINTENANCE", state: "AT_RISK", mitigation: "Backup cable staged" },
    { id: "payments", title: "Bar payment path available", ownerRole: "BAR_MANAGER", state: "READY" },
    { id: "house", title: "Bathrooms + quiet-hours protection ready", ownerRole: "MANAGER", state: "READY" },
  ],
};

