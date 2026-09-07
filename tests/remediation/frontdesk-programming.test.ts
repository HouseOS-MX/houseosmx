import {describe,expect,it,vi} from "vitest";
// This suite exercises the generic API's event-check boundary, not bed readiness.
vi.mock("@/domain/manual-readiness-boundary",()=>({manualReadinessWriteError:()=>null}));
import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import {isAllowedSharedScope,scopePermission} from "@/server/shared-state-policy";
import {sharedWriteBoundaryError} from "@/server/shared-write-boundary";

const scope="frontdesk-programming-2026-09-06";
const reader:AccessProfile={id:"reader",label:"Event viewer",mode:"USER",permissions:["EVENTS_VIEW"],properties:"ALL"};
describe("Front Desk daily event acknowledgements",()=>{
 it("accepts the daily scope requested by Front Desk without allowing arbitrary scopes",()=>{
  expect(isAllowedSharedScope(scope)).toBe(true);
  for(const value of ["frontdesk-programming","frontdesk-programming-2026-9-6",scope+"/access","frontdesk-programming-access"]){expect(isAllowedSharedScope(value)).toBe(false);}
 });
 it("allows event visibility without granting checklist execution",()=>{
  expect(hasPermission(reader,scopePermission(scope,"READ")!)).toBe(true);
  expect(hasPermission(reader,scopePermission(scope,"WRITE")!)).toBe(false);
  const executor={...reader,permissions:["EVENTS_VIEW","EVENT_CHECKLIST_EXECUTE"] as const};
  expect(scopePermission(scope,"WRITE")).toBe(executor.permissions[1]);
 });
 it("accepts an empty new day and explicit checked/unchecked acknowledgements",()=>{
  expect(sharedWriteBoundaryError(scope,null,{})).toBeNull();
  expect(sharedWriteBoundaryError(scope,{}, {"event-1:details":true,"event-1:brief":false,"event-1:owner":true,"event-1:readiness":true,"event-1:guest-impact":false})).toBeNull();
 });
 it("rejects readiness status, actor metadata and truthy strings in checklist snapshots",()=>{
  for(const value of [{"event-1:details":"true"},{"event-1:status":"VERIFIED"},{"event-1:owner":{id:"owner"}},{updatedBy:"another person"},[],null]){
   expect(sharedWriteBoundaryError(scope,{},value)).not.toBeNull();
  }
 });
 it("does not reopen canonical work or approval scopes for generic writes",()=>{
  expect(sharedWriteBoundaryError("guest-moments",{}, {status:"COMPLETED"})).toMatch(/server-owned/);
  expect(sharedWriteBoundaryError("housekeeping-2026-09-06",{}, {status:"VERIFIED"})).toMatch(/server-owned/);
 });
});
