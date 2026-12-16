import {expect,it} from "vitest";
import {byDay,initialFilters,matchingEntries,recentEntries} from "@/app/operations/audit/entries";
import type {SystemAuditEntry} from "@/server/audit-ledger";
import type {AuditRecord} from "@/domain/types";

const system:SystemAuditEntry={
  id:"1",occurredAt:"2026-12-16T05:59:00Z",actor:"Front Desk",actorName:"José M",
  action:"UPDATE_SCHEDULE",changedKeys:["scheduleAssignments"],scope:"tools",target:"week-42",
  beforeRevision:0,afterRevision:1,source:"HOUSE_OS",note:"Shift swap"
};
const operation:AuditRecord={
  id:"1",time:"00:01",occurredAt:"2026-12-16T06:01:00Z",actor:"Ana",
  type:"CLOUDBEDS_VERIFY",record:"Checked room 12"
};
const both=recentEntries([system],[operation]);

it("groups the same UTC date across midnight in Mexico City and keeps both records",()=>{
  expect(byDay(both).map(([d])=>d)).toEqual(["2026-12-16","2026-12-15"]);
  expect(both.map(e=>e.time)).toEqual(["00:01","23:59"]);
  expect(new Set(both.map(e=>e.id)).size).toBe(2);
  expect(both[1].row).toBe(system);
});

it("combines accent-insensitive search with the date, recorded name, department and source",()=>{
  const filters={query:"jose SWAP week-42",day:"2026-12-15",department:"Schedule",actor:"José M",kind:"System log"};
  expect(matchingEntries(both,filters)).toEqual([both[1]]);
  for(const key of Object.keys(filters)) expect(matchingEntries(both,{...filters,[key]:"wrong"})).toHaveLength(0);
  expect(matchingEntries(both,{...initialFilters,query:"UPDATE_SCHEDULE"})).toHaveLength(1);
  expect(matchingEntries(both,{...initialFilters,query:"room 12",department:"Front Desk"})).toEqual([both[0]]);
  expect(matchingEntries(both,initialFilters)).toEqual(both);
});

it("keeps multi-area updates as one record without guessing the department from a name or note",()=>{
  const entries=recentEntries([{...system,action:"UPDATE_SHARED_STATE",changedKeys:["payments","guestCases","publishedRoster"]},
    {...system,id:"2",action:"UPDATE_SHARED_STATE",changedKeys:["auditTrail"],note:"Bar meeting"}],[]);
  expect(entries[0].groups.sort()).toEqual(["Guest care","Money","Schedule"]);
  expect(entries[1].groups).toEqual(["General"]);
  expect(entries).toHaveLength(2);
});

it("keeps missing and invalid dates distinct from confirmed days and preserves original times",()=>{
  const items=recentEntries([],[undefined,"unknown","2026-12-15"].map((occurredAt,i)=>({...operation,id:String(i),occurredAt})));
  expect(items.every(i=>i.day==="undated"&&i.time==="00:01")).toBe(true);
  expect(matchingEntries(items,{...initialFilters,day:"2026-12-15"})).toEqual([]);
});

it("searches the full previous window, including rows hidden under older dates, without mutating either source",()=>{
  const ledger=Array.from({length:300},(_,i)=>({...system,id:String(i),target:"system-"+i}));
  const history=Array.from({length:101},(_,i)=>({...operation,id:String(i),record:"operation-"+i}));
  const entries=recentEntries(ledger,history);
  expect(entries).toHaveLength(400);
  for(const query of ["system-299","operation-99"]) expect(matchingEntries(entries,{...initialFilters,query})).toHaveLength(1);
  expect(history[100].record).toEqual("operation-100");
  expect(ledger[0].target).toEqual("system-0");
});

it("does not search raw snapshots or unrelated detail payloads",()=>{
  const entries=recentEntries([{...system,details:{hidden:"restricted"}}],[{...operation,before:"restricted",after:"restricted"}]);
  expect(matchingEntries(entries,{...initialFilters,query:"restricted"})).toEqual([]);
});
