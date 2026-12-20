import {expect,it} from "vitest";
import {canonicalScheduleAssignment,scheduleDuration,validateScheduleCandidate} from "@/domain/schedule-roster";
import {responsibilityEligibility} from "@/domain/schedule-responsibilities";
import {toolsActorScope} from "@/server/scoped-tools-access";
import type {RosterPerson,ScheduleAssignment,ToolsState} from "@/domain/tools";
import type {AccessProfile} from "@/config/access/permissions";
import type {ScheduleTemplateSlot} from "@/domain/schedule-templates";

const person:RosterPerson={id:"synthetic-bar-staff",name:"Synthetic Bar Staff",active:true,staffType:"STAFF",primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",authUserId:"synthetic-user"};
const slot:ScheduleTemplateSlot={id:"RSP-NIGHT",name:"Bar night",department:"Bar",start:"17:00",end:"00:00",weekdays:[0,1,2,3,4,5,6],headcount:1,eligibleFunctions:["Bar"],required:false,severity:"INFORM",order:4,archived:false};
const shift=(date:string,start:string,end:string):ScheduleAssignment=>canonicalScheduleAssignment({id:`${date}-${start}`,date,start,end,function:"Bar",person:person.name,personId:person.id,position:"Bar night",location:"Apapacho",status:"DRAFT"});
it.each([
 ["13:00","18:00",300,"2026-10-22"],["13:00","20:00",420,"2026-10-22"],
 ["16:00","23:00",420,"2026-10-22"],["17:00","00:00",420,"2026-10-23"],
 ["18:00","23:00",300,"2026-10-22"],["19:00","00:00",300,"2026-10-23"],
])("preserves the requested %s–%s variant without inventing simultaneous shifts",(start,end,minutes,endDate)=>{
 const row=shift("2026-10-22",String(start),String(end));expect(scheduleDuration(row)).toBe(minutes);expect(row.endDate).toBe(endDate);
});
it("keeps midnight adjacent coverage valid and rejects a real cross-day overlap",()=>{
 const eligible={...person,functions:["Front Desk","Bar"] as RosterPerson["functions"]};
 const overnight=shift("2026-10-22","19:00","01:00"),adjacent=shift("2026-10-23","01:00","02:00"),overlap=shift("2026-10-23","00:00","02:00");
 expect(validateScheduleCandidate([overnight],[eligible],"2026-10-19",adjacent)).toEqual([]);
 expect(validateScheduleCandidate([overnight],[eligible],"2026-10-19",overlap).some(issue=>issue.kind==="OVERLAP")).toBe(true);
});
it("requires the canonical Bar function even for active staff, and rejects inactive staff",()=>{
 const state={people:[person],scheduleAssignments:[]} as unknown as ToolsState;
 expect(responsibilityEligibility(state,slot,"2026-10-22","17:00","00:00",person)).toBe("Requires Bar function");
 const corrected={...person,functions:["Front Desk","Bar"] as RosterPerson["functions"]};
 expect(responsibilityEligibility({...state,people:[corrected]},slot,"2026-10-22","17:00","00:00",corrected)).toBeNull();
 expect(responsibilityEligibility(state,slot,"2026-10-22","17:00","00:00",{...corrected,active:false})).toBe("Inactive");
});
it("discloses function-based department scope without granting an own-view user department access",()=>{
 const profile:AccessProfile={id:"synthetic-user",label:"Bar",mode:"USER",permissions:["SCHEDULE_OWN_VIEW"],properties:["8335835769864192"]};
 const actor={id:"synthetic-user"},other={...shift("2026-10-22","17:00","00:00"),personId:"other-person"};
 const before=toolsActorScope({people:[person]},profile,actor),after=toolsActorScope({people:[{...person,functions:["Front Desk","Bar"]}]},profile,actor);
 expect(before.departments.has("Bar")).toBe(false);expect(after.departments.has("Bar")).toBe(true);
 expect(before.schedule(other)).toBe(false);expect(after.schedule(other)).toBe(false);
 const department=toolsActorScope({people:[{...person,functions:["Front Desk","Bar"]}]},{...profile,permissions:["SCHEDULE_DEPARTMENT_VIEW"]},actor);
 expect(department.schedule(other)).toBe(true);
});
