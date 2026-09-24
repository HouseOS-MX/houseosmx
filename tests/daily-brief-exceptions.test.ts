import {describe,expect,it} from "vitest";
import {cloudbedsReconciliationTitle,projectDailyBriefExceptions} from "@/domain/daily-brief-exceptions";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import {currentRequirementProjection} from "@/domain/current-requirement-projection";
import type {Requirement} from "@/domain/requirement";

const work=(patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({id:"departure-reconcile-1",kind:"RECONCILE",readinessReason:"DEPARTURE",reservationID:"R-1",guestName:"Guest",roomID:"cb-10-2",roomName:"10 - bed 2",units:1,priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Departure unresolved",outcome:"Front Desk confirms the current occupant before release to Cleaning.",evidence:"Current Cloudbeds state",houseRoomId:"bed-10-2",houseRoomNumber:10,houseRoomName:"Room 10",bedNumber:2,mappingConfidence:"EXACT_LABEL",...patch});
const control=(patch:Record<string,unknown>={})=>({id:"control-1",source:"GUEST",observation:"Guest follow-up unresolved",requiredOutcome:"Guest confirms recovery",owner:"Reception",deadline:"Not configured",priority:"HIGH",status:"OPEN",escalation:{level:"NONE"},...patch});
const signal=(patch:Record<string,unknown>={})=>({id:"signal-1",title:"Current service risk",summary:"Needs attention",severity:"ATTENTION",polarity:"RISK",...patch});
const requirement=(patch:Partial<Requirement>={}):Requirement=>({id:"req-1",key:"req-1",propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:"departure-reconcile-1",subjectType:"ROOM",subjectId:"bed-10-2",observation:"Current occupant state unresolved",requiredOutcome:"Confirm occupant",priority:"HIGH",status:"OPEN",ownerFunction:"Front Desk",policy:{source:"PUBLISHED_STANDARD",evidencePolicy:[],verificationPolicy:"INDEPENDENT",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-24T10:00:00Z",updatedAt:"2026-09-24T10:00:00Z",...patch});

describe("Daily Brief actionable exception truth",()=>{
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
  const active=requirement(),stale=requirement({id:"stale",sourceRef:"stale-source"});
  expect(currentRequirementProjection([active,stale],"LIVE","2026-09-24",new Set([active.sourceRef]))).toEqual([active]);
  expect(currentRequirementProjection([active,stale],"LIVE","2026-09-24",null)).toEqual([active,stale]);
 });
});
