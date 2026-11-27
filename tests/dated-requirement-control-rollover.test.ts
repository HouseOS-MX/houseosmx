import {beforeEach,describe,expect,it,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {OPERATING_DATE_SUPERSEDED,planDatedRequirementControlRollover} from "@/domain/dated-requirement-control-rollover";

const at="2026-09-24T12:00:00.000Z";
const requirement=(date:string,patch:Partial<Requirement>={}):Requirement=>({id:`REQ-${date}`,key:`property:SYSTEM:guest-data-completeness:${date}:HOUSE:guest-data-completeness:${date}:unbound`,propertyId:"8335835769864192",source:"SYSTEM",sourceRef:`guest-data-completeness:${date}`,subjectType:"HOUSE",subjectId:`guest-data-completeness:${date}`,observation:"Guest data completeness gap",requiredOutcome:"Current guest data is complete.",priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SYSTEM · CLOUDBEDS",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]},evidenceIds:[],createdAt:at,updatedAt:at,...patch});
const plan=(rows:Requirement[],patch:Partial<{operatingDate:string;successorEvidence:string}>={})=>planDatedRequirementControlRollover(rows,{operatingDate:"2026-09-24",...patch});

describe("dated Requirement control rollover planning",()=>{
 it("retains the current-date control and proposes no duplicate",()=>{const current=requirement("2026-09-24"),result=plan([current]);expect(result.currentDate.map(row=>row.requirement.id)).toEqual([current.id]);expect(result.proposedClosures).toEqual([])});
 it("terminalizes a prior-date control only when a current successor exists",()=>{const prior=requirement("2026-09-23"),current=requirement("2026-09-24"),result=plan([prior,current]);expect(result.safe).toBe(true);expect(result.proposedClosures).toMatchObject([{requirement:{id:prior.id},identity:{operatingDate:"2026-09-23"},reason:OPERATING_DATE_SUPERSEDED,successorEvidence:expect.stringContaining(current.id)}])});
 it("does not touch a future-date control",()=>{const future=requirement("2026-09-25"),current=requirement("2026-09-24"),result=plan([future,current]);expect(result.futureDate.map(row=>row.requirement.id)).toEqual([future.id]);expect(result.proposedClosures).toEqual([])});
 it("does not classify a non-date-scoped Requirement",()=>{const permanent=requirement("2026-09-23",{sourceRef:"operating-rule:stayover",subjectId:"stayover-condition"}),result=plan([permanent,requirement("2026-09-24")]);expect(result.activeDateScoped).toBe(1);expect(result.excludedActive.map(row=>row.id)).toContain(permanent.id)});
 it("blocks malformed or ambiguous controls",()=>{const malformed=requirement("2026-09-23",{subjectId:"wrong"}),duplicate=requirement("2026-09-24",{id:"current-2"}),result=plan([malformed,requirement("2026-09-24"),duplicate]);expect(result.safe).toBe(false);expect(result.blocked).toHaveLength(1);expect(result.proposedClosures).toEqual([])});
 it.each([
  ["assigned",{assignedPersonId:"operator-1"}],
  ["evidence",{evidenceIds:["evidence-1"]}],
  ["related",{relatedRequirementIds:["REQ-child"]}],
  ["domain link",{eventId:"event-1"}],
  ["in progress",{status:"IN_PROGRESS" as const}],
 ])("keeps a prior control active when %s history may still require it",(_,patch)=>{const result=plan([requirement("2026-09-23",patch),requirement("2026-09-24")]);expect(result.proposedClosures).toEqual([]);expect(result.blocked).toHaveLength(1)});
 it("accepts an authoritative current source evaluation without creating a duplicate Requirement",()=>{const result=plan([requirement("2026-09-23")],{successorEvidence:"Authoritative current source state evaluated."});expect(result.safe).toBe(true);expect(result.currentDate).toEqual([]);expect(result.proposedClosures).toHaveLength(1)});
});

const state=vi.hoisted(()=>({rows:[] as Requirement[],superseded:[] as Requirement[],events:[] as any[]}));
vi.mock("@/server/binding-store",()=>({
 listAllRequirements:async()=>state.rows,
 supersedeRequirements:async(rows:Requirement[],input:{terminalizedAt:string})=>{state.superseded=rows.map(row=>({...row,status:"SUPERSEDED",updatedAt:input.terminalizedAt}));state.rows=state.rows.map(row=>state.superseded.find(next=>next.id===row.id)||row);return state.superseded},
 appendOperationalEvents:async(events:any[])=>{state.events.push(...events);return events},
}));
vi.mock("@/server/house-store",()=>({readCurrentHouseDayMetadata:async()=>({operatingDate:"2026-09-24"}),getSharedDocument:async()=>null,saveSharedDocument:async()=>({ok:true})}));
import {autoRolloverDatedRequirementControls,reconcileDatedRequirementControlRollover} from "@/server/dated-requirement-control-rollover";

describe("dated Requirement control rollover persistence",()=>{
 beforeEach(()=>{state.rows=[requirement("2026-09-23"),requirement("2026-09-24")];state.superseded=[];state.events=[]});
 it("preserves history, records the narrow reason, does not delete, and is idempotent",async()=>{
  const first=await reconcileDatedRequirementControlRollover("APPLY");expect(first.applied).toBe(1);expect(state.rows).toHaveLength(2);expect(state.superseded[0]).toMatchObject({id:"REQ-2026-09-23",status:"SUPERSEDED"});expect(state.events).toHaveLength(1);expect(state.events[0].payload).toMatchObject({reason:OPERATING_DATE_SUPERSEDED,priorOperatingDate:"2026-09-23",currentOperatingDate:"2026-09-24",hardDeleted:false,terminalizedAt:expect.any(String)});
  const terminalTimestamp=state.superseded[0].updatedAt;const second=await reconcileDatedRequirementControlRollover("APPLY");expect(second.applied).toBe(0);expect(state.events).toHaveLength(1);expect(state.rows.find(row=>row.id==="REQ-2026-09-23")?.updatedAt).toBe(terminalTimestamp);
 });
 it("does not mutate automatically before the reviewed lifecycle is enabled",async()=>{const result=await autoRolloverDatedRequirementControls({operatingDate:"2026-09-24",actor:"SYSTEM",successorEvidence:"Current source read."});expect(result).toBeNull();expect(state.superseded).toEqual([]);expect(state.events).toEqual([])});
});

