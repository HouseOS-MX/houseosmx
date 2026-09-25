import {beforeEach,expect,it,vi} from "vitest";
import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";

const state=vi.hoisted(()=>({retained:[] as Requirement[],controls:{} as Record<string,RequirementLifecycleControl>,updated:null as RequirementLifecycleControl|null}));
vi.mock("@/server/binding-store",()=>({
 listAllRequirements:vi.fn(async()=>state.retained),
 appendOperationalEvent:vi.fn(async()=>({})),
}));
vi.mock("@/server/requirement-lifecycle-store",()=>({
 listRequirementLifecycleControls:vi.fn(async()=>state.controls),
 updateRequirementLifecycleControl:vi.fn(async(id:string,_actor:string,updater:(current:RequirementLifecycleControl)=>RequirementLifecycleControl)=>{
  const control=updater(state.controls[id]);state.updated=control;return{control,changed:true,revision:1};
 }),
}));

import {reconcileRequirementLifecycleControls} from "@/server/requirement-lifecycle-reconciler";

const requirement=(index:number,status:Requirement["status"]="OPEN"):Requirement=>({id:`req-${String(index).padStart(4,"0")}`,key:`key-${index}`,propertyId:"P",source:"SYSTEM",sourceRef:`source-${index}`,subjectType:"HOUSE",subjectId:"P",observation:"Synthetic",requiredOutcome:"Resolve",priority:"NORMAL",status,ownerFunction:"Management",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-01T00:00:00.000Z",updatedAt:"2026-09-01T00:00:00.000Z"});

beforeEach(()=>{state.updated=null;state.retained=Array.from({length:1001},(_,index)=>requirement(index,index===1000?"VERIFIED":"OPEN"));state.controls={"req-0000":{requirementId:"req-0000",statusOverride:"WAITING_DEPENDENCY",dependencyIds:["req-1000"],updatedAt:"2026-09-01T00:00:00.000Z"}};});

it("resolves lifecycle dependencies found beyond the former 1,000-row ceiling",async()=>{
 const result=await reconcileRequirementLifecycleControls([state.retained[0]],new Date("2026-09-02T00:00:00.000Z"));
 expect(result.changedIds).toEqual(["req-0000"]);
 expect(state.updated?.dependencyIds).toEqual([]);
 expect(state.updated?.statusOverride).toBe("OPEN");
});
