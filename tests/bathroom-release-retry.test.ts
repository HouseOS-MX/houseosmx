import {mkdtempSync, rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import type {DatabaseSync} from "node:sqlite";
import {expect, it, vi} from "vitest";

it("records one bathroom failure when two identical submissions reach the server together",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"houseos-condition-retry-"));
 try{
  for(const name of ["VERCEL","VERCEL_ENV","SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY","HOUSEOS_REQUIRE_MANAGED_DB"])vi.stubEnv(name,"");
  vi.stubEnv("HOUSEOS_DB_PATH",join(dir,"test.sqlite"));
  vi.stubGlobal("fetch",()=>{throw Error("External requests disabled");});
  const store=await import("@/server/house-store");
  const {reportBathroomFailure}=await import("@/server/w35-condition-service");
  const {listOperationalEvents}=await import("@/server/binding-store");
  await store.saveSharedDocument("tools",{standards:[],checklists:[],maintenanceTickets:[]},0,"Synthetic");
  const input={observationId:"synthetic-repeat",location:"Synthetic bathroom",problemClass:"CLEANLINESS" as const,detail:"A synthetic test condition",actor:{id:"synthetic",name:"Synthetic"}};
  const [first,second]=await Promise.all([reportBathroomFailure(input),reportBathroomFailure(input)]);
  expect(second.condition.id).toBe(first.condition.id);
  await reportBathroomFailure(input);
  const events=await listOperationalEvents({requirementId:first.condition.id});
  expect(events.filter(event=>event.eventType==="BATHROOM_CONDITION_FAILED")).toHaveLength(1);
  await expect(reportBathroomFailure({...input,detail:"Different information on the old submission"})).rejects.toThrow("different details");
 }finally{
  const dbs=globalThis as typeof globalThis & {__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};
  dbs.__houseOsDb?.close();dbs.__houseOsBindingDb?.close();
  delete dbs.__houseOsDb;delete dbs.__houseOsBindingDb;
  vi.unstubAllEnvs();vi.unstubAllGlobals();
  rmSync(dir,{recursive:true,force:true});
 }
});
