type Row=Record<string,unknown>;
const object=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const array=(value:unknown)=>Array.isArray(value)?value:[];
const record=(value:unknown)=>object(value)||{};

/**
 * Read-time schema compatibility for historical/partial House documents.
 *
 * Empty collection defaults mean "no record was present in this document",
 * never "the hotel has no real-world issue." No operating date, room state,
 * metric or external fact is manufactured here. The persisted document is not
 * rewritten merely by reading it.
 */
export function withRuntimeStateCollections(value:unknown):unknown{
 const row=object(value);if(!row)return value;
 return{
  ...row,
  rooms:record(row.rooms),
  roomControls:record(row.roomControls),
  simulationRoomSignals:record(row.simulationRoomSignals),
  eventControls:record(row.eventControls),
  simulationEventSignals:record(row.simulationEventSignals),
  exceptions:array(row.exceptions),
  tasks:array(row.tasks),
  developmentTaskArchive:array(row.developmentTaskArchive),
  eventItems:array(row.eventItems),
  eventPreflight:record(row.eventPreflight),
  cashRequests:array(row.cashRequests),
  cashSources:record(row.cashSources),
  payments:array(row.payments),
  guestCases:array(row.guestCases),
  auditTrail:array(row.auditTrail),
  handovers:array(row.handovers),
  standardAudits:array(row.standardAudits),
 };
}
