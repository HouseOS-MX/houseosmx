import {describe,expect,it} from "vitest";
import {addScheduleDays,assignmentsForDepartment,movedScheduleAssignment,peopleForDepartment,resizedScheduleAssignment,scheduleDepartmentViews,scheduleDuration,scheduleIssues,scheduleWeekDates,timeMinutes,validateScheduleCandidate,weekStartForDate} from "@/domain/schedule-roster";
import type {RosterPerson,ScheduleAssignment} from "@/domain/tools";
import {roleHasPermission} from "@/config/access/permissions";

const person=(id="P1",functions:RosterPerson["functions"]=["Front Desk"]):RosterPerson=>({id,name:id,primaryFunction:functions[0],functions,phone:"",active:true});
const shift=(patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id:"S1",date:"2026-09-21",function:"Front Desk",position:"Reception",person:"P1",personId:"P1",start:"08:00",end:"16:00",location:"Reception",status:"DRAFT",...patch});

describe("weekly roster domain",()=>{
 it("uses a Monday through Sunday UTC-noon week identity",()=>{expect(weekStartForDate("2026-09-27")).toBe("2026-09-21");expect(scheduleWeekDates("2026-09-21")).toEqual(["2026-09-21","2026-09-22","2026-09-23","2026-09-24","2026-09-25","2026-09-26","2026-09-27"])});
 it("moves one canonical assignment without creating a duplicate",()=>{const original=shift(),moved=movedScheduleAssignment(original,"2026-09-23","10:30");expect(moved).toMatchObject({id:"S1",date:"2026-09-23",start:"10:30",end:"18:30",status:"DRAFT"});expect(original.date).toBe("2026-09-21")});
 it("preserves duration during a drag move",()=>expect(scheduleDuration(movedScheduleAssignment(shift({start:"09:15",end:"13:45"}),"2026-09-22","11:00"))).toBe(270));
 it("resizes either canonical edge without creating another assignment",()=>{const original=shift();expect(resizedScheduleAssignment(original,"start","07:30")).toMatchObject({id:"S1",start:"07:30",end:"16:00",status:"DRAFT"});expect(resizedScheduleAssignment(original,"end","17:30")).toMatchObject({id:"S1",start:"08:00",end:"17:30",status:"DRAFT"});expect(original).toMatchObject({start:"08:00",end:"16:00"})});
 it("rejects an invalid resize through the same Week Integrity validation",()=>expect(validateScheduleCandidate([], [person()],"2026-09-21",resizedScheduleAssignment(shift(),"end","08:00")).map(row=>row.kind)).toContain("TIME"));
 it("treats department tabs as projections over the same canonical assignments",()=>{const rows=[shift(),shift({id:"S2",function:"Bar"})];expect(assignmentsForDepartment(rows,"ALL")).toBe(rows);expect(assignmentsForDepartment(rows,"Bar").map(row=>row.id)).toEqual(["S2"]);expect(rows).toHaveLength(2)});
 it("uses the fixed operational department views regardless of profile functions",()=>{expect(scheduleDepartmentViews).toEqual(["ALL","Front Desk","Bar","Cleaning","Maintenance","Night"]);expect(scheduleDepartmentViews).not.toContain("Management");expect(scheduleDepartmentViews).not.toContain("Activities");expect(scheduleDepartmentViews).toContain("Maintenance")});
 it("keeps the Housekeeping view when no Cleaning profile or assignment exists",()=>{expect(scheduleDepartmentViews).toContain("Cleaning");expect(assignmentsForDepartment([shift()],"Cleaning")).toEqual([]);expect(peopleForDepartment([person()],"Cleaning")).toEqual([person()])});
 it("maps Cleaning assignments only into Housekeeping while All House retains canonical identity",()=>{const cleaning=shift({id:"S2",function:"Cleaning"}),bar=shift({id:"S3",function:"Bar"}),rows=[shift(),cleaning,bar];expect(assignmentsForDepartment(rows,"Cleaning")).toEqual([cleaning]);expect(assignmentsForDepartment(rows,"Front Desk")).toEqual([rows[0]]);expect(assignmentsForDepartment(rows,"Bar")).toEqual([bar]);expect(assignmentsForDepartment(rows,"ALL")).toBe(rows);expect(new Set(assignmentsForDepartment(rows,"ALL").map(row=>row.id)).size).toBe(rows.length)});
 it("shows a cross-function person as eligible in each canonical function view",()=>{const multi=person("P1",["Front Desk","Bar"]);expect(peopleForDepartment([multi],"Front Desk")).toEqual([multi]);expect(peopleForDepartment([multi],"Bar")).toEqual([multi]);expect(peopleForDepartment([multi],"Cleaning")).toEqual([multi])});
 it("moves a shift across midnight without shortening it",()=>{const candidate=movedScheduleAssignment(shift(),"2026-09-22","20:00");expect(candidate.end).toBe("04:00");expect(candidate.endDate).toBe("2026-09-23");expect(validateScheduleCandidate([], [person()],"2026-09-21",candidate)).toEqual([])});
 it("parses valid time and rejects invalid time",()=>{expect(timeMinutes("23:45")).toBe(1425);expect(timeMinutes("24:00")).toBeNull();expect(timeMinutes("08:72")).toBeNull()});
 it("allows end before start as the following day",()=>expect(scheduleIssues([shift({end:"07:30"})],[person()],"2026-09-21")).toEqual([]));
 it("requires canonical person identity",()=>expect(scheduleIssues([shift({personId:undefined})],[person()],"2026-09-21").map(row=>row.kind)).toContain("INCOMPLETE"));
 it("rejects missing canonical person",()=>expect(scheduleIssues([shift({personId:"MISSING"})],[person()],"2026-09-21").map(row=>row.kind)).toContain("PERSON"));
 it("rejects inactive people",()=>expect(scheduleIssues([shift()],[{...person(),active:false}],"2026-09-21").map(row=>row.kind)).toContain("ELIGIBILITY"));
 it("allows active staff outside their usual department with no warnings",()=>expect(scheduleIssues([shift({function:"Bar"})],[person()],"2026-09-21")).toEqual([]));
 it("allows multi-function eligibility",()=>expect(scheduleIssues([shift({function:"Bar"})],[person("P1",["Front Desk","Bar"])],"2026-09-21")).toEqual([]));
 it("rejects overlap for the same person and day",()=>expect(scheduleIssues([shift(),shift({id:"S2",start:"15:00",end:"18:00"})],[person()],"2026-09-21").map(row=>row.kind)).toContain("OVERLAP"));
 it("allows touching shifts",()=>expect(scheduleIssues([shift({end:"12:00"}),shift({id:"S2",start:"12:00"})],[person()],"2026-09-21")).toEqual([]));
 it("allows different people at the same time",()=>expect(scheduleIssues([shift(),shift({id:"S2",person:"P2",personId:"P2"})],[person(),person("P2")],"2026-09-21")).toEqual([]));
 it("rejects a candidate outside the selected week",()=>expect(validateScheduleCandidate([], [person()],"2026-09-21",shift({date:addScheduleDays("2026-09-21",7)})).map(row=>row.kind)).toContain("WEEK"));
 it("requires position and location",()=>expect(scheduleIssues([shift({position:"",location:""})],[person()],"2026-09-21").map(row=>row.kind)).toContain("INCOMPLETE"));
 it("does not invent coverage blockers for an empty day",()=>expect(scheduleIssues([shift()],[person()],"2026-09-21")).toEqual([]));
 it("exposes the Schedule route to roles that already hold property scheduling authority",()=>{expect(roleHasPermission("Owner","TOOLS_SCHEDULE")).toBe(true);expect(roleHasPermission("General Manager","TOOLS_SCHEDULE")).toBe(true)});
 it("preserves Reception read/write restrictions",()=>{expect(roleHasPermission("Reception","TOOLS_SCHEDULE")).toBe(false);expect(roleHasPermission("Reception","SHIFT_EDIT")).toBe(false);expect(roleHasPermission("Reception","SCHEDULE_OWN_VIEW")).toBe(true)});
});
