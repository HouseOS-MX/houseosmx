import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {requirementCoverage,requirementCoverageIntervention} from "@/domain/requirement-coverage";
import type {RosterPerson,ScheduleAssignment} from "@/domain/tools";

const requirement=(patch:Partial<Requirement>={}):Requirement=>({id:"req",key:"key",propertyId:"8335835769864192",source:"SYSTEM",sourceRef:"source",subjectType:"HOUSE",subjectId:"house",observation:"Outcome required",requiredOutcome:"Outcome achieved",priority:"HIGH",status:"OPEN",ownerFunction:"Front Desk",assignedPersonId:"p1",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T05:00:00.000Z",updatedAt:"2026-09-05T05:00:00.000Z",...patch});
const people:RosterPerson[]=[{id:"p1",name:"A",primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",active:true},{id:"p2",name:"B",primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",active:true}];
const shift=(personId:string,start:string,end:string,date="2026-09-04"):ScheduleAssignment=>({id:`${personId}-${start}`,date,function:"Front Desk",position:"Reception",person:personId,personId,start,end,location:"Reception",status:"PUBLISHED"});

describe("Requirement owner coverage",()=>{
 it("uses the House OS operating day for an overnight shift",()=>{const coverage=requirementCoverage(requirement(),[shift("p1","23:00","07:00")],people,new Date("2026-09-05T07:00:00.000Z"),"2026-09-04");expect(coverage.state).toBe("AVAILABLE")});
 it("does not manufacture unavailability when no roster is published",()=>{const coverage=requirementCoverage(requirement(),[],people,new Date("2026-09-05T18:00:00.000Z"),"2026-09-05");expect(coverage.state).toBe("COVERAGE_UNCONFIRMED");expect(requirementCoverageIntervention(requirement(),coverage).required).toBe(false)});
 it("routes urgent unowned work to GM when published coverage proves no owner is on shift",()=>{const r=requirement({assignedPersonId:undefined}),coverage=requirementCoverage(r,[shift("p1","08:00","16:00","2026-09-05")],people,new Date("2026-09-06T00:30:00.000Z"),"2026-09-05");expect(coverage.state).toBe("NO_OWNER_AVAILABLE");expect(requirementCoverageIntervention(r,coverage).level).toBe("GM")});
 it("detects an off-shift assigned owner while another owner is available",()=>{const coverage=requirementCoverage(requirement(),[shift("p1","08:00","12:00","2026-09-05"),shift("p2","12:00","20:00","2026-09-05")],people,new Date("2026-09-05T20:00:00.000Z"),"2026-09-05");expect(coverage.state).toBe("ASSIGNED_OWNER_UNAVAILABLE");expect(coverage.onShiftPersonIds).toEqual(["p2"])});
 it("requires manager resolution for normal unassigned work when an on-shift candidate exists",()=>{const r=requirement({priority:"NORMAL",assignedPersonId:undefined}),coverage=requirementCoverage(r,[shift("p2","08:00","20:00","2026-09-05")],people,new Date("2026-09-05T18:00:00.000Z"),"2026-09-05");expect(coverage.state).toBe("UNASSIGNED");expect(requirementCoverageIntervention(r,coverage).level).toBe("MANAGER")});
});
