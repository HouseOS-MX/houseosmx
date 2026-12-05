import {describe,expect,it} from "vitest";
import {cloudbedsReconciliationTitle,projectDailyBriefExceptions,selectDailyBriefExceptions} from "@/domain/daily-brief-exceptions";
import {applyCaseTransition} from "@/domain/guest-case-lifecycle";
import type {GuestCase} from "@/domain/types";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import {currentRequirementProjection} from "@/domain/current-requirement-projection";
import type {Requirement} from "@/domain/requirement";

const work=(patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({id:"departure-reconcile-1",kind:"RECONCILE",readinessReason:"DEPARTURE",reservationID:"R-1",guestName:"Guest",roomID:"cb-10-2",roomName:"10 - bed 2",units:1,priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Departure unresolved",outcome:"Front Desk confirms the current occupant before release to Cleaning.",evidence:"Current Cloudbeds state",houseRoomId:"bed-10-2",houseRoomNumber:10,houseRoomName:"Room 10",bedNumber:2,mappingConfidence:"EXACT_LABEL",...patch});
const control=(patch:Record<string,unknown>={})=>({id:"control-1",source:"GUEST",observation:"Guest follow-up unresolved",requiredOutcome:"Guest confirms recovery",owner:"Reception",deadline:"Not configured",priority:"HIGH",status:"OPEN",escalation:{level:"NONE"},...patch});
const signal=(patch:Record<string,unknown>={})=>({id:"signal-1",title:"Current service risk",summary:"Needs attention",severity:"ATTENTION",polarity:"RISK",...patch});
const requirement=(patch:Partial<Requirement>={}):Requirement=>({id:"req-1",key:"req-1",propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:"departure-reconcile-1",subjectType:"ROOM",subjectId:"bed-10-2",observation:"Current occupant state unresolved",requiredOutcome:"Confirm occupant",priority:"HIGH",status:"OPEN",ownerFunction:"Front Desk",policy:{source:"PUBLISHED_STANDARD",evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-24T10:00:00Z",updatedAt:"2026-09-24T10:00:00Z",...patch});

describe("Daily Brief actionable exception truth",()=>{
 it.each(["historical","overdue","yesterday","today","unresolved","recent"])("excludes %s Room Move Turnover without a replacement count",label=>{
  const controls=[control({id:label,observation:"Room move turnover · Synthetic guest · Assignment moved",priority:"CRITICAL",escalation:{level:"CRITICAL"}})];
  const before=JSON.stringify(controls);
  expect(projectDailyBriefExceptions({signals:[],controls,cloudbedsWork:[]})).toEqual([]);
  expect(JSON.stringify(controls)).toBe(before);
 });
 it("preserves each Occupancy Threshold verbatim, No-show, conflicting occupancy and unrelated exceptions",()=>{
  const thresholds=[
   signal({id:"threshold-5",title:"Occupancy Threshold · 2026-10-05",summary:"2026-10-05 · 65/116 physical units · 56.03% · BELOW_THRESHOLD."}),
   signal({id:"threshold-4",title:"Occupancy Threshold · 2026-10-04",summary:"2026-10-04 · 75/116 physical units · 64.66% · BELOW_THRESHOLD."}),
   signal({id:"threshold-6",title:"Occupancy Threshold · 2026-10-06",summary:"2026-10-06 · 58/116 physical units · 50% · BELOW_THRESHOLD."}),
  ];
  const input={signals:thresholds,controls:[control({observation:"No-show · Synthetic guest · Source status unchanged"}),control({id:"other",observation:"Guest follow-up unresolved"})],cloudbedsWork:[work({readinessReason:"OCCUPANCY_CONFLICT"})]};
  const expected=projectDailyBriefExceptions(input);
  const withMove=projectDailyBriefExceptions({...input,controls:[...input.controls,control({id:"move",observation:"Room move turnover · Another guest · Assignment moved"})]});
  expect(withMove).toEqual(expected);
  expect(withMove).toHaveLength(6);
  expect(withMove.slice(0,3).map(({title,summary})=>({title,summary}))).toEqual(thresholds.map(({title,summary})=>({title,summary})));
  expect(withMove.some(row=>row.title.startsWith("No-show · "))).toBe(true);
  expect(withMove.some(row=>row.title.startsWith("Conflicting current occupancy · "))).toBe(true);
 });
 it("selects the exact category rather than words in another exception's guest or detail",()=>{
  const retained={title:"No-show · Room move turnover · Detail mentions Room move turnover"};
  expect(selectDailyBriefExceptions([retained,{title:"Room Move Turnover · Synthetic guest"},{title:"Room move turnover"}])).toEqual([retained]);
 });
 it("leaves Room Move Turnover canonical records actionable through their normal lifecycle",()=>{
  const guest:GuestCase={id:"synthetic-move",time:"2026-10-02T13:00:00Z",guest:"Synthetic guest",category:"Room move turnover",severity:"high",detail:"Assignment moved",guestOwner:"Front Desk",opsOwner:"Cleaning",status:"OPEN",blockedUnitIds:["synthetic-unit"]};
  const before=JSON.stringify(guest);
  expect(projectDailyBriefExceptions({signals:[],controls:[control({observation:`${guest.category} · ${guest.guest} · ${guest.detail}`})],cloudbedsWork:[]})).toEqual([]);
  expect(JSON.stringify(guest)).toBe(before);
  const progressed=applyCaseTransition(guest,{type:"START_CARE"},{operationId:"start-care",expectedVersion:0},{id:"synthetic-operator",displayName:"Synthetic operator"},"2026-10-02T14:00:00Z");
  expect(progressed).toMatchObject({id:guest.id,category:guest.category,status:"RECOVERY_IN_PROGRESS",opsOwner:"Cleaning",blockedUnitIds:guest.blockedUnitIds});
  expect(progressed.lifecycleVersion).toBe(1);
 });
 it("labels only genuinely unmapped work as unmapped",()=>{
  expect(cloudbedsReconciliationTitle(work({mappingConfidence:"UNMAPPED",houseRoomId:null}))).toBe("Unmapped Cloudbeds unit · 10 - bed 2");
  expect(cloudbedsReconciliationTitle(work())).toBe("Current occupant state unresolved · 10 · Room 10 · Bed 2");
 });
 it("keeps conflicting current occupancy actionable",()=>{
  expect(cloudbedsReconciliationTitle(work({readinessReason:"OCCUPANCY_CONFLICT"}))).toBe("Conflicting current occupancy · 10 · Room 10 · Bed 2");
 });
 it("does not turn normal turnover, vacant-dirty, blocked inventory or strengths into exceptions",()=>{
  const normal=work({id:"turnover-1",kind:"TURNOVER",priority:"STANDARD",ownerFunction:"Cleaning"});
  expect(projectDailyBriefExceptions({signals:[signal({polarity:"STRENGTH"})],controls:[control({source:"HOUSEKEEPING",observation:"Normal turnover"})],cloudbedsWork:[normal]})).toEqual([]);
 });
 it("pauses categorized Housekeeping alerts while preserving guest and Front Desk reconciliation",()=>{
  const controls=[control({source:'STANDARD',standardId:'std-bathroom',sourceRef:'bathroom-condition:101'}),control({id:'guest',owner:'Cleaning'})];
  const signals=[signal({id:'hk',domain:'HOUSEKEEPING'}),signal({id:'guest',domain:'GUEST_EXPERIENCE'})];
  const cases=projectDailyBriefExceptions({signals,controls,cloudbedsWork:[work()]});
  expect(cases.map(row=>row.id)).toEqual(['signal:guest','control:guest','cloudbeds:departure-reconcile-1']);
 });
 it("counts the full current actionable set and removes resolved controls",()=>{
  const result=projectDailyBriefExceptions({signals:[signal(),signal({id:"signal-2"})],controls:[control(),control({id:"resolved",status:"RESOLVED"})],cloudbedsWork:[work()]});
  expect(result).toHaveLength(4);
  expect(result.some(row=>row.id.includes("resolved"))).toBe(false);
 });
 it("keeps real ownership but never fabricates one and suppresses configuration jargon",()=>{
  const result=projectDailyBriefExceptions({signals:[],controls:[control(),control({id:"unowned",owner:"",deadline:null})],cloudbedsWork:[]});
  expect(result[0]).toMatchObject({owner:"Reception",deadline:null});
  expect(result[1]).toMatchObject({owner:null,deadline:null});
  expect(JSON.stringify(result)).not.toContain("Not configured");
 });
 it("uses current authoritative references in live mode while preserving history when the source is unavailable",()=>{
  const retired=requirement(),active=requirement({id:"physical",sourceRef:"turnover-bed-1"}),stale=requirement({id:"stale",sourceRef:"stale-source"});
  expect(currentRequirementProjection([retired,active,stale],"LIVE","2026-09-24",new Set([active.sourceRef,retired.sourceRef]))).toEqual([active]);
  expect(currentRequirementProjection([retired,active,stale],"LIVE","2026-09-24",null)).toEqual([active,stale]);
 });
});
