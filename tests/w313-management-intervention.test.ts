import {describe,expect,it} from "vitest";
import {managementInterventionDecision} from "@/domain/management-intervention";

const deadline=(level:"NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER"="NONE",notify:string[]=[])=>(
 {level,reason:level==="NONE"?"Within published escalation window":`Published ${level} escalation`,notify,overdueMinutes:level==="NONE"?0:15,acknowledged:false} as const
);
const response=(level:"NONE"|"MANAGER"|"GM"="NONE")=>({level,reason:level==="NONE"?"No response SLA breach":`${level} response SLA`,required:level!=="NONE"} as const);
const coverage=(level:"NONE"|"MANAGER"|"GM"="NONE")=>({level,reason:level==="NONE"?"Assigned owner is available":`${level} coverage intervention`,required:level!=="NONE"} as const);
const arrival=(level:"NONE"|"STAFF"|"MANAGER"|"GM")=>({risk:level==="GM"?"CRITICAL":level==="MANAGER"?"AT_RISK":level==="STAFF"?"ATTENTION":"NORMAL",minutesToArrival:level==="GM"?30:level==="MANAGER"?90:180,intervention:{level,required:level==="MANAGER"||level==="GM",reason:`${level} turnover arrival consequence`},enforcement:"ENFORCED"} as const);

describe("W3.13 unified management intervention",()=>{
 it("returns no intervention when every governed source is within control",()=>{
  const result=managementInterventionDecision({operatingMode:"LIVE",deadline:deadline(),response:response(),coverage:coverage(),arrival:arrival("NONE")});
  expect(result.level).toBe("NONE");expect(result.contributors).toEqual([]);expect(result.required).toBe(false);
 });

 it("selects the highest consequence while retaining every contributing cause",()=>{
  const result=managementInterventionDecision({operatingMode:"LIVE",deadline:deadline("ATTENTION"),response:response("GM"),coverage:coverage("MANAGER"),arrival:arrival("MANAGER")});
  expect(result.level).toBe("GM");expect(result.source).toBe("RESPONSE_SLA");expect(result.contributors.map(item=>item.source)).toEqual(["RESPONSE_SLA","TURNOVER_ARRIVAL_RISK","OWNER_COVERAGE","PUBLISHED_DEADLINE_POLICY"]);
 });

 it("allows OWNER only when a published escalation policy explicitly says OWNER",()=>{
  const result=managementInterventionDecision({operatingMode:"LIVE",deadline:deadline("OWNER",["Owner"]),response:response("GM"),coverage:coverage("GM"),arrival:arrival("GM")});
  expect(result.level).toBe("OWNER");expect(result.source).toBe("PUBLISHED_DEADLINE_POLICY");expect(result.notify).toContain("Owner");
  const withoutPublishedOwner=managementInterventionDecision({operatingMode:"LIVE",deadline:deadline(),response:response("GM"),coverage:coverage("GM"),arrival:arrival("GM")});
  expect(withoutPublishedOwner.level).toBe("GM");
 });

 it("uses deterministic source precedence when two causes require the same level",()=>{
  const result=managementInterventionDecision({operatingMode:"LIVE",deadline:deadline(),response:response("MANAGER"),coverage:coverage("MANAGER"),arrival:arrival("MANAGER")});
  expect(result.level).toBe("MANAGER");expect(result.source).toBe("TURNOVER_ARRIVAL_RISK");expect(result.contributors).toHaveLength(3);
 });

 it("keeps all intervention consequences observational outside LIVE mode",()=>{
  const result=managementInterventionDecision({operatingMode:"DEVELOPMENT",deadline:deadline("OWNER",["Owner"]),response:response("GM"),coverage:coverage("GM"),arrival:arrival("GM")});
  expect(result.level).toBe("NONE");expect(result.observedLevel).toBe("OWNER");expect(result.source).toBe("OPERATING_MODE");expect(result.required).toBe(false);expect(result.contributors[0]?.level).toBe("OWNER");
 });
});
