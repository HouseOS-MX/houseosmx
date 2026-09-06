import {beforeEach,describe,expect,it,vi} from "vitest";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import type {Requirement} from "@/domain/requirement";
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.get,saveSharedDocuments:mocks.save}));
import {commitHousekeepingWork} from "@/server/housekeeping-work-command";
import {workStartClockWrite} from "@/server/work-start-commit";
const at="2026-09-05T18:00:00.000Z";
const item:CloudbedsWorkItem={id:"turnover-bed-1",kind:"TURNOVER",reservationID:"res-1",guestName:"Guest",roomID:"bed-1",roomName:"Bed 1",units:1,ownerFunction:"Cleaning",dueAt:"14:00",outcome:"Ready",evidence:"Physical inspection",priority:"STANDARD",workReleased:true};
const requirement:Requirement={id:"11111111-1111-4111-8111-111111111111",key:"req-1",propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:item.id,subjectType:"ROOM",subjectId:"bed-1",observation:"Departure",requiredOutcome:"Ready",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:at,updatedAt:at};
const input={date:"2026-09-05",item,action:"START" as const,actorName:"Cleaner",actorId:"cleaner-1",requirement};
function doc(scope:string,state:unknown,revision=1){return{scope,state,revision,updatedAt:at,updatedBy:"Test"};}
beforeEach(()=>{vi.clearAllMocks();mocks.get.mockImplementation(async(scope:string)=>scope.startsWith("housekeeping-")?doc(scope,{[item.id]:{status:"OPEN",evidence:[]}}):doc(scope,{controls:{}}));mocks.save.mockResolvedValue({ok:true,documents:[]});});
describe("Housekeeping work and response clocks commit together",()=>{
 it("saves START, first clocks and the semantic event in one call",async()=>{
  const result=await commitHousekeepingWork(input);expect(result.next.status).toBe("IN_PROGRESS");expect(mocks.save).toHaveBeenCalledTimes(1);
  const [writes,actor,events]=mocks.save.mock.calls[0];expect(actor).toBe("Cleaner");expect(writes.map((w:{scope:string})=>w.scope)).toEqual(["housekeeping-2026-09-05","requirement-lifecycle-v1"]);
  expect(writes[1].state.controls[requirement.id].firstActionAt).toBe(result.next.updatedAt);expect(events[0].eventType).toBe("TURNOVER_START");expect(events[0].payload.actorUserId).toBe("cleaner-1");
 });
 it("invalid START does not write work, clocks or history",async()=>{mocks.get.mockImplementation(async(scope:string)=>doc(scope,{[item.id]:{status:"SUBMITTED",evidence:[]}}));await expect(commitHousekeepingWork(input)).rejects.toThrow(/cannot start/);expect(mocks.save).not.toHaveBeenCalled();});
 it("occupied or unreleased beds cannot start",async()=>{await expect(commitHousekeepingWork({...input,item:{...item,roomOccupied:true}})).rejects.toThrow(/not released/);await expect(commitHousekeepingWork({...input,item:{...item,workReleased:false}})).rejects.toThrow(/not released/);expect(mocks.save).not.toHaveBeenCalled();});
 it("a changed blocker snapshot fails closed instead of accepting its new revision",async()=>{mocks.save.mockResolvedValue({ok:false,conflictScope:"tools"});await expect(commitHousekeepingWork({...input,assertions:[{scope:"tools",assertOnly:true,expectedRevision:3}]})).rejects.toThrow(/truth changed/);expect(mocks.save).toHaveBeenCalledTimes(1);});
 it("a database event failure is not reported as a successful work transition",async()=>{mocks.save.mockRejectedValue(new Error("Event insert failed"));await expect(commitHousekeepingWork(input)).rejects.toThrow("Event insert failed");});
 it("preserves existing clocks across rework",()=>{const old=doc("requirement-lifecycle-v1",{controls:{[requirement.id]:{requirementId:requirement.id,dependencyIds:[],firstActionAt:at,firstAcknowledgedAt:at,updatedAt:at}}});expect(workStartClockWrite(old,requirement.id,"Another actor","2026-09-05T19:00:00Z")).toBeNull();});
});
