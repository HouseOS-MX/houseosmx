import {beforeAll,afterAll,describe,expect,it} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {saveSharedDocuments,getSharedDocument} from "@/server/house-db";
import {prepareSharedCommit} from "@/server/shared-commit";
const root=mkdtempSync(path.join(tmpdir(),"houseos-commit-"));
const prior=process.env.HOUSEOS_DB_PATH;
beforeAll(()=>{process.env.HOUSEOS_DB_PATH=path.join(root,"test.sqlite");});
afterAll(()=>{const cache=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};cache.__houseOsDb?.close();delete cache.__houseOsDb;if(prior===undefined)delete process.env.HOUSEOS_DB_PATH;else process.env.HOUSEOS_DB_PATH=prior;rmSync(root,{recursive:true,force:true});});
const event=(id=randomUUID())=>({id,propertyId:"8335835769864192",eventType:"TEST_COMMAND",source:"TEST",entityType:"TASK",entityId:"task-1",actor:"Test actor",payload:{status:"IN_PROGRESS"}});
const events=()=>{const db=new DatabaseSync(path.join(root,"test.sqlite"));try{return db.prepare("SELECT * FROM houseos_operational_events").all();}finally{db.close();}};
describe("atomic shared commands against real SQLite",()=>{
 it("commits work, clocks and semantic history together",()=>{
  const result=saveSharedDocuments([{scope:"work",state:{status:"IN_PROGRESS"},expectedRevision:0},{scope:"clocks",state:{firstActionAt:"2026-09-05T18:00:00Z"},expectedRevision:0}],"Test actor",[event()]);
  expect(result.ok).toBe(true);expect(getSharedDocument("work")?.revision).toBe(1);expect(getSharedDocument("clocks")?.revision).toBe(1);
  expect(events().filter(row=>row.event_type==="TEST_COMMAND")).toHaveLength(1);
 });
 it("a conflict on a later write changes no earlier state and creates no event",()=>{
  const before=events().length;
  const result=saveSharedDocuments([{scope:"work",state:{status:"SUBMITTED"},expectedRevision:1},{scope:"clocks",state:{changed:true},expectedRevision:0}],"Test actor",[event()]);
  expect(result.ok).toBe(false);expect(getSharedDocument("work")?.state).toEqual({status:"IN_PROGRESS"});expect(events()).toHaveLength(before);
 });
 it("event insertion failure rolls back every document and its revision receipt",()=>{
  const duplicate=randomUUID();saveSharedDocuments([{scope:"prior",state:{value:1},expectedRevision:0}],"Test actor",[event(duplicate)]);
  const before=events().length;
  expect(()=>saveSharedDocuments([{scope:"work",state:{status:"VERIFIED"},expectedRevision:1},{scope:"never-created",state:{value:1},expectedRevision:0}],"Test actor",[event(duplicate)])).toThrow();
  expect(getSharedDocument("work")?.revision).toBe(1);expect(getSharedDocument("never-created")).toBeNull();expect(events()).toHaveLength(before);
 });
 it("read assertions protect decisions without mutating the checked document",()=>{
  const first=saveSharedDocuments([{scope:"asserted",state:{blocked:false},expectedRevision:0}],"actor");expect(first.ok).toBe(true);
  const result=saveSharedDocuments([{scope:"asserted",assertOnly:true,expectedRevision:1},{scope:"action",state:{started:true},expectedRevision:0}],"actor",[event()]);
  expect(result.ok).toBe(true);expect(getSharedDocument("asserted")?.revision).toBe(1);
  const conflict=saveSharedDocuments([{scope:"asserted",assertOnly:true,expectedRevision:0},{scope:"action",state:{started:false},expectedRevision:1}],"actor");
  expect(conflict.ok).toBe(false);expect(getSharedDocument("action")?.revision).toBe(1);
 });
 it("rejects duplicate scopes before a write",()=>{expect(()=>saveSharedDocuments([{scope:"same",state:{},expectedRevision:0},{scope:"same",state:{},expectedRevision:0}],"Test actor")).toThrow(/unique/);expect(getSharedDocument("same")).toBeNull();});
 it("rejects invalid revisions and duplicate event IDs",()=>{
  expect(()=>prepareSharedCommit([{scope:"x",state:{},expectedRevision:-1}],"actor")).toThrow(/revision/);
  const duplicate=event();expect(()=>prepareSharedCommit([{scope:"x",state:{},expectedRevision:0}],"actor",[duplicate,duplicate])).toThrow(/Duplicate/);
 });
 it("ordinary single-document commits also retain a non-sensitive revision receipt",()=>{const result=saveSharedDocuments([{scope:"sensitive",state:{secret:"not-for-the-event-ledger"},expectedRevision:0}],"Test actor");expect(result.ok).toBe(true);const receipt=events().find(row=>row.entity_id==="sensitive");expect(String(receipt?.payload_json)).not.toContain("not-for-the-event-ledger");expect(receipt?.event_type).toBe("SHARED_DOCUMENT_COMMITTED");});
});
