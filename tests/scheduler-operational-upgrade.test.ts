import {describe,expect,it} from "vitest";
import type {RosterPerson,ScheduleAssignment} from "@/domain/tools";
import {coverageStateFor,defaultSchedulePolicy,movedScheduleAssignment,peopleForDepartment,publishReadiness,scheduleCoverage,scheduleDuration,scheduleIssues,scheduleTemplates,validateScheduleCandidate,weeklyMinutesByPerson} from "@/domain/schedule-roster";
import {sharedToolsDenial} from "@/server/shared-tools-authorization";
import type {AccessProfile} from "@/config/access/permissions";

const person=(id="P1",functions:RosterPerson["functions"]=["Front Desk"]):RosterPerson=>({id,name:id,primaryFunction:functions[0],functions,phone:"",active:true});
const shift=(patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id:"S1",date:"2026-09-21",function:"Front Desk",position:"Reception",person:"P1",personId:"P1",start:"07:00",end:"14:00",location:"Reception",status:"DRAFT",...patch});
const noCoverage={...defaultSchedulePolicy,coverage:[]};
const actor={id:"owner",displayName:"Owner Test",userCode:"01"};
const profile=(permissions:AccessProfile["permissions"]):AccessProfile=>({id:"p",label:"test",mode:"USER",properties:["8335835769864192"],permissions});

describe("Scheduler operational upgrade",()=>{
 it("calculates cross-midnight duration without splitting the canonical assignment",()=>expect(scheduleDuration(shift({start:"21:00",end:"02:00"}))).toBe(300));
 it("moves an overnight shift and preserves its duration",()=>expect(movedScheduleAssignment(shift({start:"21:00",end:"02:00"}),"2026-09-22","23:00")).toMatchObject({date:"2026-09-22",start:"23:00",end:"04:00"}));
 it("detects overlap across midnight",()=>expect(scheduleIssues([shift({start:"21:00",end:"02:00"}),shift({id:"S2",date:"2026-09-22",start:"01:00",end:"07:00"})],[person()],"2026-09-21",noCoverage).map(x=>x.kind)).toContain("OVERLAP"));
 it("includes overnight work in de-duplicated weekly hours",()=>expect(weeklyMinutesByPerson([shift({start:"21:00",end:"02:00"}),shift({id:"S2",date:"2026-09-22",start:"01:00",end:"03:00"})]).get("P1")).toBe(360));
 it("filters eligibility from canonical Work Profile functions",()=>expect(peopleForDepartment([person("P1",["Front Desk","Bar"]),person("P2",["Cleaning"])],"Bar").map(x=>x.id)).toEqual(["P1"]));
 it("provides four editable standard templates",()=>expect(scheduleTemplates.map(x=>[x.position,x.start,x.end])).toEqual([["Front Desk","07:00","14:00"],["Front Desk","14:00","21:00"],["FD Volunteer","11:00","16:00"],["FD Volunteer","16:00","21:00"]]));
 it("allows multiple non-overlapping shifts in one day",()=>expect(scheduleIssues([shift({end:"11:00"}),shift({id:"S2",start:"11:00",end:"16:00"})],[person()],"2026-09-21",noCoverage).filter(x=>x.kind==="OVERLAP")).toEqual([]));
 it("flags overlapping shifts as blocking",()=>expect(scheduleIssues([shift(),shift({id:"S2",start:"13:00",end:"16:00"})],[person()],"2026-09-21",noCoverage).find(x=>x.kind==="OVERLAP")?.severity).toBe("BLOCKING"));
 it("flags excessive weekly hours without double-counting overlap",()=>{const rows=Array.from({length:7},(_,i)=>shift({id:`S${i}`,date:`2026-09-${21+i}`,start:"07:00",end:"15:00"}));expect(weeklyMinutesByPerson(rows).get("P1")).toBe(56*60);expect(scheduleIssues(rows,[person()],"2026-09-21",noCoverage).map(x=>x.kind)).toContain("WEEKLY_HOURS")});
 it("warns on excessive consecutive workdays",()=>{const rows=Array.from({length:7},(_,i)=>shift({id:`S${i}`,date:`2026-09-${21+i}`}));expect(scheduleIssues(rows,[person()],"2026-09-21",noCoverage).map(x=>x.kind)).toContain("CONSECUTIVE_DAYS")});
 it("reports coverage under, covered, and over",()=>{const coverage=scheduleCoverage([shift(),shift({id:"S2",person:"P2",personId:"P2"})],"2026-09-21");expect(coverage.find(x=>x.date==="2026-09-21"&&x.policy.id==="FD-AM")?.state).toBe("OVER_COVERED");expect(coverage.find(x=>x.date==="2026-09-21"&&x.policy.id==="FD-PM")?.state).toBe("UNDER_COVERED");expect(scheduleCoverage([shift()],"2026-09-21").find(x=>x.date==="2026-09-21"&&x.policy.id==="FD-AM")?.state).toBe("COVERED")});
 it("reports unconfigured coverage as UNKNOWN",()=>expect(coverageStateFor(3)).toEqual({state:"UNKNOWN",gap:0}));
 it("allows a warning-only long shift to be saved for explicit publish review",()=>expect(validateScheduleCandidate([], [person()],"2026-09-21",shift({start:"07:00",end:"21:00"}))).toEqual([]));
 it("blocks publish for critical uncovered coverage",()=>expect(publishReadiness(scheduleIssues([],[],"2026-09-21",defaultSchedulePolicy)).state).toBe("BLOCKING"));
 it("requires warning acknowledgement but no blocker when only warnings remain",()=>expect(publishReadiness([{kind:"LONG_SHIFT",severity:"WARNING",message:"review"}])).toEqual({state:"WARNING",blockingCount:0,warningCount:1}));
 it("keeps Management schedulable in All House through canonical eligibility",()=>expect(peopleForDepartment([person("M",["Management"])],"ALL").map(x=>x.id)).toEqual(["M"]));
 it("enforces critical publish readiness server-side",()=>{const before={schedulePublications:{},scheduleAssignments:[],people:[]},after={...before,schedulePublications:{"2026-09-21":{weekStart:"2026-09-21",status:"PUBLISHED"}}};expect(sharedToolsDenial(before,after,profile("ALL"),actor)).toMatch(/publish blocked/i)});
 it("requires a matching audited warning acknowledgement server-side",()=>{const people=[person(),person("P2")],rows=Array.from({length:7},(_,day)=>[shift({id:`AM-${day}`,date:`2026-09-${21+day}`}),shift({id:`PM-${day}`,date:`2026-09-${21+day}`,start:"14:00",end:"21:00"})]).flat();rows.push(shift({id:"EXTRA",person:"P2",personId:"P2"}));const before={schedulePublications:{},scheduleAssignments:rows,people},publication={weekStart:"2026-09-21",status:"PUBLISHED",publishedAt:"2026-09-23T12:00:00.000Z",publishedBy:actor.displayName};expect(sharedToolsDenial(before,{...before,schedulePublications:{"2026-09-21":publication}},profile("ALL"),actor)).toMatch(/audited acknowledgement/);expect(sharedToolsDenial(before,{...before,schedulePublications:{"2026-09-21":{...publication,warningCount:10,warningOverrideAt:"2026-09-23T12:00:00.000Z",warningOverrideBy:actor.displayName}}},profile("ALL"),actor)).toBeNull()});
 it("preserves Reception publish denial",()=>{const before={schedulePublications:{},scheduleAssignments:[],people:[]},after={...before,schedulePublications:{"2026-09-21":{weekStart:"2026-09-21",status:"PUBLISHED"}}};expect(sharedToolsDenial(before,after,profile(["SCHEDULE_OWN_VIEW"]),actor)).toMatch(/SCHEDULE_PUBLISH/)});
});
