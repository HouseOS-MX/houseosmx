import {describe,expect,it} from "vitest";
import {projectFinancialManagementAlerts,projectManagementAlerts,projectSecondaryManagementAlerts} from "@/domain/management-alerts";
import type {OverviewRevenuePeriod,OverviewRevenueSection,WeeklyRevenuePerformance} from "@/domain/overview-financial-pulse";

const period=(key:"TODAY"|"MONTH",pace:"ON_PACE"|"WATCH"|"AT_RISK"|"NOT_ESTABLISHED",state:OverviewRevenuePeriod["state"]="LIVE"):OverviewRevenuePeriod=>({key,label:key==="TODAY"?"Today":"This month",amount:100,currency:"MXN",state,source:"canonical",basis:"approved",coverage:{available:1,required:1,label:"1/1"},pace:{state:pace,percent:pace==="NOT_ESTABLISHED"?null:85,expected:120,variance:-20,label:pace==="NOT_ESTABLISHED"?"Pace not established · missing comparison":"Canonical evaluator"},comparison:{value:null,label:"none"},series:[]});
const section=(row:OverviewRevenuePeriod):OverviewRevenueSection=>({available:true,periods:[row]});
const weekly=(state:WeeklyRevenuePerformance["state"]="ON_PACE",completedDays=2):WeeklyRevenuePerformance=>({state,reason:`Canonical weekly evaluator says ${state}`,week:{monday:"2026-09-14",sunday:"2026-09-20",completedThrough:completedDays?"2026-09-15":null,completedDays},bed:{state:"ON_PACE",percent:100,currentRevenue:100,comparisonRevenue:100,currentDates:[],comparisonDates:[],source:"DFR",basis:"completed",reason:"complete"},bar:{state:"ON_PACE",percent:100,currentRevenue:100,comparisonRevenue:100,currentDates:[],comparisonDates:[],source:"Parrot",basis:"completed",reason:"complete"},provisional:{date:"2026-09-16",bedRevenue:10,bedState:"LIVE",barRevenue:10,barState:"LIVE"}});
const base=()=>({asOf:"2026-09-16T18:00:00.000Z",bed:section(period("MONTH","ON_PACE")),bar:section(period("TODAY","ON_PACE")),weekly:weekly(),discountReview:null,reputation:{propertyId:"8335835769864192",freshness:"CURRENT" as const,observedDate:"2026-09-16",rating:9.4,reviewCount:1243},controls:[],visibility:{bed:true,bar:true,operational:true}});

describe("Management Alerts v1 projection",()=>{
  it("projects Bed and LIVE Bar WATCH/AT_RISK from canonical evaluator states without recalculating them",()=>{
    const input=base();input.bed=section(period("MONTH","WATCH"));input.bar=section(period("TODAY","AT_RISK"));
    expect(projectManagementAlerts(input).alerts.map(row=>[row.source,row.severity])).toEqual([["BAR_REVENUE","AT_RISK"],["BED_REVENUE","WATCH"]]);
  });
  it("keeps NOT_ESTABLISHED and stale Bar states as data conditions rather than action alerts",()=>{
    const input=base();input.bed=section(period("MONTH","NOT_ESTABLISHED","INCOMPLETE"));input.bar=section(period("TODAY","WATCH","STALE"));
    const result=projectManagementAlerts(input);
    expect(result.alerts).toEqual([]);expect(result.conditions.map(row=>row.source)).toContain("BED_REVENUE");
  });
  it("does not alert on a Monday weekly result with zero completed days",()=>{
    const input=base();input.weekly=weekly("NOT_ESTABLISHED",0);
    const result=projectManagementAlerts(input);expect(result.alerts.some(row=>row.source==="WEEKLY_REVENUE")).toBe(false);expect(result.conditions.some(row=>row.source==="WEEKLY_REVENUE")).toBe(true);
  });
  it("projects established weekly, discount, and reputation conditions with stable identities",()=>{
    const input=base();input.weekly=weekly("WATCH");input.discountReview={state:"ALERT",period:"week",salesBeforeDiscounts:100,discounts:11,ratePct:11,sourceState:"LIVE",coverage:"7/7",reason:"Above approved threshold",ruleKey:"property:BAR_DISCOUNT_GT_10:week"};input.reputation={...input.reputation,freshness:"STALE",observedDate:"2026-08-01"};
    const first=projectManagementAlerts(input),second=projectManagementAlerts(input);
    expect(new Set(first.alerts.map(row=>row.source))).toEqual(new Set(["WEEKLY_REVENUE","BAR_DISCOUNT","HOSTELWORLD_REPUTATION"]));expect(first.alerts.map(row=>row.id)).toEqual(second.alerts.map(row=>row.id));
  });
  it("surfaces only current critical or governed-intervention Requirements and removes resolved source rows naturally",()=>{
    const input=base();input.controls=[{requirementId:"R1",priority:"CRITICAL",observation:"Safety control open",requiredOutcome:"Verify safety",owner:"Manager",status:"OPEN",operatingMode:"DEVELOPMENT",management:{level:"NONE",required:false,reason:"observational"}},{requirementId:"R2",priority:"HIGH",observation:"Normal queue work",requiredOutcome:"Complete",owner:"Reception",status:"OPEN",operatingMode:"DEVELOPMENT",management:{level:"NONE",required:false,reason:"observational"}}];
    expect(projectManagementAlerts(input).alerts.filter(row=>row.source==="REQUIREMENT").map(row=>row.id)).toEqual(["requirement:R1"]);
    input.controls=[];expect(projectManagementAlerts(input).alerts.some(row=>row.source==="REQUIREMENT")).toBe(false);
  });
  it("gives Owner, GM, and Reception only the subsets allowed by existing source permissions",()=>{
    const input=base();input.bed=section(period("MONTH","AT_RISK"));input.bar=section(period("TODAY","WATCH"));input.reputation={...input.reputation,freshness:"STALE"};input.controls=[{requirementId:"R1",priority:"CRITICAL",observation:"Critical",requiredOutcome:"Resolve",owner:"Manager",status:"OPEN",operatingMode:"LIVE",management:{level:"GM",required:true,reason:"Published intervention"}}];
    const owner=projectManagementAlerts(input);expect(new Set(owner.alerts.map(row=>row.source))).toEqual(new Set(["BED_REVENUE","BAR_REVENUE","HOSTELWORLD_REPUTATION","REQUIREMENT"]));
    input.visibility={bed:false,bar:true,operational:true};const gm=projectManagementAlerts(input);expect(new Set(gm.alerts.map(row=>row.source))).toEqual(new Set(["BAR_REVENUE","HOSTELWORLD_REPUTATION","REQUIREMENT"]));
    input.visibility={bed:false,bar:false,operational:false};const reception=projectManagementAlerts(input);expect(reception.alerts.map(row=>row.source)).toEqual(["HOSTELWORLD_REPUTATION"]);expect(reception.policy).toEqual({persisted:false,acknowledgement:false,occupancyAlert:false});
  });
  it("keeps the financial and secondary projections independently composable",()=>{
    const input=base();input.bed=section(period("MONTH","WATCH"));input.reputation={...input.reputation,freshness:"STALE"};input.controls=[{requirementId:"R1",priority:"CRITICAL",observation:"Critical",requiredOutcome:"Resolve",owner:"Manager",status:"OPEN",operatingMode:"LIVE",management:{level:"GM",required:true,reason:"Published intervention"}}];
    const combined=projectManagementAlerts(input);
    const financial=projectFinancialManagementAlerts(input);
    const secondary=projectSecondaryManagementAlerts(input);
    expect(financial.alerts.map(row=>row.source)).toEqual(["BED_REVENUE"]);
    expect(new Set(secondary.alerts.map(row=>row.source))).toEqual(new Set(["HOSTELWORLD_REPUTATION","REQUIREMENT"]));
    expect(new Set([...financial.alerts,...secondary.alerts].map(row=>row.id))).toEqual(new Set(combined.alerts.map(row=>row.id)));
    expect(new Set([...financial.conditions,...secondary.conditions].map(row=>row.id))).toEqual(new Set(combined.conditions.map(row=>row.id)));
  });
  it("projects one management alert from the canonical conduct case and suppresses its duplicate Requirement alert",()=>{
    const input:any=base();input.guestConduct=[{id:"GI-1",category:"Guest Conduct & Safety",status:"OPEN",guest:"Synthetic Guest",location:"Room 01",conduct:{policyLevel:3,offenseLabel:"Aggression or threats",occurredAt:"2026-09-16T01:00:00.000Z",classificationState:"POLICY_ASSIGNED",outcome:"OPEN",requiredActions:["Notify management immediately."]}}];input.controls=[{requirementId:"R-GI-1",sourceRef:"GI-1",priority:"HIGH",observation:"Duplicate requirement",requiredOutcome:"Act",owner:"Management",status:"OPEN",operatingMode:"LIVE",management:{level:"GM",required:true,reason:"Intervention"}}];
    const result=projectManagementAlerts(input),conduct=result.alerts.filter(row=>row.source==="GUEST_CONDUCT");
    expect(conduct).toHaveLength(1);expect(conduct[0]).toMatchObject({id:"guest-conduct:GI-1",severity:"HIGH_PRIORITY",owner:"Management"});expect(result.alerts.some(row=>row.id==="requirement:R-GI-1")).toBe(false);
  });
});
