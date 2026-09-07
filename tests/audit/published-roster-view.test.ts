import {describe,it,expect} from "vitest";
import {publishedRosterView} from "@/domain/published-roster-view";
import {sharedWriteBoundaryError} from "@/server/shared-write-boundary";
import type {ScheduleAssignment} from "@/domain/tools";
const shift:ScheduleAssignment={id:"s1",date:"2026-09-06",function:"Night",position:"Night Staff",person:"Fictional Night",personId:"p1",start:"22:00",end:"07:00",location:"House",status:"PUBLISHED"};
describe("one published schedule source",()=>{
 it("reads published assignments with their existing identity and source time",()=>{const source={scheduleAssignments:[shift,{...shift,id:"draft",status:"DRAFT" as const}]};const result=publishedRosterView(source,"2026-09-06T12:00:00Z");expect(result?.assignments).toHaveLength(1);expect(result?.assignments[0]).toMatchObject({id:"s1",personId:"p1",end:"07:00"});expect(result?.publishedAt).toBe("2026-09-06T12:00:00Z");expect(source.scheduleAssignments[0].status).toBe("PUBLISHED");});
 it("clears the projection after unpublication and never invents a publication time",()=>{expect(publishedRosterView({scheduleAssignments:[{...shift,status:"DRAFT"}]},"2026-09-06T12:00:00Z")).toBeNull();expect(publishedRosterView({scheduleAssignments:[shift]})).toBeNull();});
 it("rejects client roster publication through generic House snapshots",()=>{expect(sharedWriteBoundaryError("house",{publishedRoster:null},{publishedRoster:publishedRosterView({scheduleAssignments:[shift]},"2026-09-06T12:00:00Z")})).toMatch(/server-owned/);});
});
