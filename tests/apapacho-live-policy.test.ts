import {describe,expect,it} from "vitest";
import {withApapachoLivePolicy} from "@/config/properties/apapacho-live-policy";
import type {StandardTemplateDefinition} from "@/domain/tools";

const newerNoShow:StandardTemplateDefinition={
 id:"std-frontdesk-noshow",title:"Future no-show policy",area:"Front Desk",version:3,status:"PUBLISHED",owner:"Management",intent:"Future version",criteria:["future"],evidence:"future",verifier:"Management",frequency:"Every no-show",failureResponse:"Keep open",changeNote:"Test future version",
 execution:{enabled:true,trigger:"GUEST_CASE",conditions:[{field:"category",operator:"EQ",value:"No-show"}],checklistId:"cl-frontdesk-noshow-resolution",requiredOutcome:"Future governed outcome",ownerFunction:"Front Desk",evidencePolicy:["INSPECTION"],verificationPolicy:"FUNCTIONAL_LEAD",independentVerification:false,deadline:{source:"NONE"},escalation:[]},
};

describe("Apapacho canonical live policy projection",()=>{
 it("injects the published Front Desk no-show Standard into an empty Tools document",()=>{
  const tools=withApapachoLivePolicy({});
  const noShow=tools.standards?.find(row=>row.id==="std-frontdesk-noshow");
  expect(noShow?.version).toBe(2);
  expect(noShow?.status).toBe("PUBLISHED");
  expect(noShow?.execution?.verificationPolicy).toBe("FUNCTIONAL_LEAD");
  expect(tools.checklists?.some(row=>row.id==="cl-frontdesk-noshow-resolution"&&row.status==="PUBLISHED")).toBe(true);
 });

 it("injects the published capacity exception policy and independent verification contract",()=>{
  const tools=withApapachoLivePolicy({});
  const capacity=tools.standards?.find(row=>row.id==="std-capacity-exception");
  expect(capacity?.version).toBe(1);
  expect(capacity?.status).toBe("PUBLISHED");
  expect(capacity?.execution?.trigger).toBe("CLOUDBEDS_CAPACITY");
  expect(capacity?.execution?.independentVerification).toBe(true);
  expect(capacity?.execution?.escalation).toEqual([]);
  expect(tools.checklists?.some(row=>row.id==="cl-capacity-exception-resolution"&&row.status==="PUBLISHED")).toBe(true);
 });

 it("replaces an equal-version stale copy but preserves unrelated Tools content",()=>{
  const tools=withApapachoLivePolicy({
   standards:[{...newerNoShow,version:2,status:"DRAFT",title:"Stale local copy"}],
   calendarEvents:[{id:"EV-1",title:"Keep me",type:"EVENT",date:"2026-09-05",start:"18:00",end:"20:00",location:"Roof",owner:"Activities",status:"PUBLISHED",guestFacing:true}],
  });
  expect(tools.standards?.find(row=>row.id==="std-frontdesk-noshow")?.title).toBe("No-show resolution");
  expect(tools.standards?.find(row=>row.id==="std-frontdesk-noshow")?.status).toBe("PUBLISHED");
  expect(tools.calendarEvents?.[0]?.id).toBe("EV-1");
 });

 it("never overwrites a genuinely newer stored policy version",()=>{
  const tools=withApapachoLivePolicy({standards:[newerNoShow]});
  expect(tools.standards?.find(row=>row.id==="std-frontdesk-noshow")?.version).toBe(3);
  expect(tools.standards?.find(row=>row.id==="std-frontdesk-noshow")?.title).toBe("Future no-show policy");
 });
});
