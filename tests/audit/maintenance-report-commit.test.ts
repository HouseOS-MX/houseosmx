import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import type {DatabaseSync} from "node:sqlite";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";
import {getRequirementByKey,upsertRequirement} from "@/server/binding-store";
import {commitToolsCommand} from "@/server/tools-command-commit";
import {maintenanceCommandRequirements} from "@/server/maintenance-command-requirements";
import {maintenanceCandidates} from "@/server/requirement-engine";
import {OperationContext,operationContext} from "@/server/operation-context";
import type {MaintenanceTicket} from "@/domain/tools";
const root=mkdtempSync(path.join(tmpdir(),"houseos-maintenance-")),prior=process.env.HOUSEOS_DB_PATH;
beforeAll(()=>{process.env.HOUSEOS_DB_PATH=path.join(root,"test.sqlite");});
afterAll(()=>{const cache=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};cache.__houseOsBindingDb?.close();delete cache.__houseOsBindingDb;cache.__houseOsDb?.close();delete cache.__houseOsDb;if(prior===undefined)delete process.env.HOUSEOS_DB_PATH;else process.env.HOUSEOS_DB_PATH=prior;rmSync(root,{recursive:true,force:true});});
const actor={id:"independent-owner",displayName:"Test owner"};
const ticket:MaintenanceTicket={id:"synthetic-report-ticket",title:"Fictional handle",detail:"Synthetic loose handle for isolated test",area:"Bar",problemClass:"Fixture",owner:"Maintenance",status:"SUBMITTED",severity:"NORMAL",evidence:["Five-minute movement test"],reportedAt:"2026-09-06T12:00:00Z",due:"Within 3 days",assignedPersonId:"person1",assignedPersonName:"Test worker",requiredOutcome:"Handle remains stable after test",assignmentDue:"2026-09-06T23:00:00Z",submittedById:"worker",submittedAt:"2026-09-06T13:00:00Z"};
const key=maintenanceCandidates(ticket,{})[0].key;
describe("Maintenance ticket and retained report share a transaction",()=>{
 it("creates the requirement immediately and closes it with the actual inspection identity",async()=>{
  expect((await commitToolsCommand(null,{maintenanceTickets:[ticket]},actor,"MAINTENANCE_STATUS",ticket.id)).ok).toBe(true);
  const first=await getRequirementByKey(key);expect(first?.status).toBe("WAITING_VERIFICATION");
  const closed:MaintenanceTicket={...ticket,status:"CLOSED",verifiedById:actor.id,verifiedByName:actor.displayName,verifiedAt:"2026-09-06T14:00:00Z",verification:"Independent movement test: handle stable for five minutes."};
  expect((await commitToolsCommand(await getSharedDocument("tools"),{maintenanceTickets:[closed]},actor,"MAINTENANCE_STATUS",ticket.id)).ok).toBe(true);
  const saved=await getRequirementByKey(key);expect(saved?.id).toBe(first?.id);expect(saved?.status).toBe("VERIFIED");expect(saved?.verification?.verifiedBy).toBe(actor.displayName);expect(saved?.satisfiedAt).toBe(closed.verifiedAt);
 });
 it("reopened work does not retain a verified report or previous inspection",async()=>{
  expect((await commitToolsCommand(await getSharedDocument("tools"),{maintenanceTickets:[{...ticket,status:"DIAGNOSING"}]},actor,"MAINTENANCE_STATUS",ticket.id)).ok).toBe(true);
  const saved=await getRequirementByKey(key);expect(saved?.status).toBe("IN_PROGRESS");expect(saved?.verification).toBeUndefined();expect(saved?.satisfiedAt).toBeUndefined();
 });
 it("a concurrent requirement update rolls back the ticket and its history",async()=>{
  const before=(await getSharedDocument("tools"))!,state={maintenanceTickets:[{...ticket,status:"ASSIGNED" as const}]};
  const requirements=await maintenanceCommandRequirements(before.state as {},state),existing=(await getRequirementByKey(key))!;
  await upsertRequirement({...existing,observation:"Concurrent observation"});
  const result=await saveSharedDocuments([{scope:"tools",state,expectedRevision:before.revision}],actor.displayName,[{propertyId:"8335835769864192",eventType:"MUST_ROLL_BACK",source:"TEST",entityType:"MAINTENANCE",entityId:ticket.id,actor:actor.displayName,payload:{}}],requirements);
  expect(result.ok).toBe(false);expect(await getSharedDocument("tools")).toEqual(before);expect((await getRequirementByKey(key))?.observation).toBe("Concurrent observation");
  const cache=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};expect(cache.__houseOsDb!.prepare("SELECT count(*) AS n FROM houseos_operational_events WHERE event_type='MUST_ROLL_BACK'").get()?.n).toBe(0);
 });
 it("nested operations retain requirement changes in the outer atomic write set",async()=>{
  const context=new OperationContext();await operationContext.run(context,async()=>{expect((await commitToolsCommand(await getSharedDocument("tools"),{maintenanceTickets:[ticket]},actor,"MAINTENANCE_STATUS",ticket.id)).ok).toBe(true);});
  expect(context.requirementWrites.find(row=>row.key===key)?.state?.status).toBe("WAITING_VERIFICATION");expect((await getRequirementByKey(key))?.status).toBe("IN_PROGRESS");
 });
});
