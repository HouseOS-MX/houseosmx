import {afterEach,expect,it,vi} from "vitest";
import {assignResponsibility,assignmentResponsibilityName,changeResponsibilityTimes,ensureOperatingWeek,operatingWeek,responsibilityAssignments,responsibilityEligibility,responsibilityForAssignment} from "@/domain/schedule-responsibilities";
import {operatingResponsibilities} from "@/config/operations/schedule-responsibilities";
import {appendScheduleAssignments,publishScheduleWeek} from "@/domain/schedule-commands";
import {scheduleEditedState} from "@/domain/schedule-roster";
import {sharedToolsDenial} from "@/server/shared-tools-authorization";
import type {ToolsState,RosterPerson} from "@/domain/tools";
import type {AccessProfile,Permission} from "@/config/access/permissions";
const week="2026-09-28",property="8335835769864192";
const people:RosterPerson[]=[{id:"one",name:"One",active:true,functions:["Front Desk"],primaryFunction:"Front Desk",phone:""},{id:"two",name:"Two",active:true,functions:["Front Desk","Bar"],primaryFunction:"Front Desk",phone:"",staffType:"STAFF"},{id:"bar",name:"Bar",active:true,functions:["Bar"],primaryFunction:"Bar",phone:""},{id:"inactive",name:"Inactive",active:false,functions:["Front Desk"],primaryFunction:"Front Desk",phone:""}];
const seed=():ToolsState=>({scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:structuredClone(people),calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const actor={id:"manager",displayName:"Manager",userCode:"1"};
const profile=(permissions:Permission[]|"ALL"="ALL",properties=[property]):AccessProfile=>({id:"manager",label:"Manager",mode:"USER",permissions,properties});
const denied=(before:ToolsState,after:ToolsState,access=profile())=>sharedToolsDenial(before,after,access,actor);
const assign=(s=seed(),slot="FD-STAFF-AM",person="one",date=week,rowId?:string)=>assignResponsibility(s,week,slot,date,person,()=>slot+"-"+date,rowId);
afterEach(()=>vi.useRealTimers());
it("shows the four approved responsibilities on read without writing a document",()=>{const s=seed(),snapshot=operatingWeek(s,week);expect(snapshot.slots.map(row=>[row.name,row.start,row.end])).toEqual([["FD Staff AM","07:00","14:00"],["FD Volunteer AM","11:00","16:00"],["FD Staff PM","14:00","21:00"],["FD Volunteer PM","16:00","21:00"]]);expect(s.scheduleTemplateWeeks).toBeUndefined();});
it.each(["FD-STAFF-AM","FD-VOLUNTEER-AM","FD-STAFF-PM","FD-VOLUNTEER-PM"])("permits missing type and contextual STAFF for %s",slot=>{for(const person of ["one","two"]){const before=seed(),after=assign(before,slot,person);expect(after.scheduleAssignments).toHaveLength(1);expect(denied(before,after)).toBeNull();expect(after.people).toEqual(before.people);}});
it("persists background definition and assignment in the same canonical document",()=>{const before=seed(),saved=assign(before),reloaded=JSON.parse(JSON.stringify(saved)) as ToolsState;expect(denied(before,saved,profile(["SHIFT_EDIT","SHIFT_CREATE","SHIFT_ASSIGN"]))).toBeNull();expect(responsibilityAssignments(reloaded,operatingWeek(reloaded,week),operatingResponsibilities[0],week)[0].id).toBe(saved.scheduleAssignments[0].id);expect(ensureOperatingWeek(reloaded,week)).toBe(reloaded);});
it("replacement keeps the canonical ID; removal returns the same responsibility to OPEN",()=>{const saved=assign(),id=saved.scheduleAssignments[0].id,replaced=assign(saved,"FD-STAFF-AM","two",week,id);expect(replaced.scheduleAssignments).toHaveLength(1);expect(replaced.scheduleAssignments[0]).toMatchObject({id,personId:"two"});expect(denied(saved,replaced)).toBeNull();const removed=scheduleEditedState(replaced,[],new Set([week]));expect(denied(replaced,removed)).toBeNull();expect(responsibilityAssignments(removed,operatingWeek(removed,week),operatingResponsibilities[0],week)).toEqual([]);});
it("rejects a duplicate position even for another person",()=>expect(()=>assign(assign(),"FD-STAFF-AM","two")).toThrow(/already/));
it("C-SUP-02A retains two distinct canonical seats for existing multi-person Bar coverage",()=>{
 const initial=seed();
 initial.scheduleResponsibilityDefinitions=[{id:"RSP-BAR-SUPPORT@1",responsibilityId:"RSP-BAR-SUPPORT",propertyId:property,revision:1,effectiveFrom:week,oneDay:false,active:true,slot:{id:"RSP-BAR-SUPPORT",name:"Bar volunteer coverage",department:"Bar",start:"19:00",end:"00:00",weekdays:[0,1,2,3,4,5,6],headcount:2,eligibleFunctions:["Bar"],required:false,severity:"INFORM",order:4,archived:false}}];
 const first=assignResponsibility(initial,week,"RSP-BAR-SUPPORT",week,"bar",()=>"bar-first");
 const second=assignResponsibility(first,week,"RSP-BAR-SUPPORT",week,"two",()=>"bar-second");
 expect(denied(first,second)).toBeNull();
 expect(second.scheduleAssignments.map(row=>row.templateSeat)).toEqual([0,1]);
 expect(()=>assignResponsibility(second,week,"RSP-BAR-SUPPORT",week,"two",()=>"bar-third")).toThrow(/already/);
 const removed=scheduleEditedState(second,second.scheduleAssignments.filter(row=>row.id!=="bar-first"),new Set([week]));
 const refilled=assignResponsibility(removed,week,"RSP-BAR-SUPPORT",week,"bar",()=>"bar-refilled");
 expect(denied(removed,refilled)).toBeNull();
 expect(refilled.scheduleAssignments.map(row=>row.templateSeat)).toEqual([1,0]);
});
it.each(["inactive"])("rejects established eligibility conflict %s",person=>expect(()=>assign(seed(),"FD-STAFF-AM",person)).toThrow(/eligible/));
it("shows ineligible reasons, but no invented type requirement",()=>{expect(responsibilityEligibility(seed(),operatingResponsibilities[1],week,"11:00","16:00",people[0])).toBeNull();expect(responsibilityEligibility(seed(),operatingResponsibilities[0],week,"07:00","14:00",people[2])).toBeNull();expect(denied(seed(),assign(seed(),"FD-STAFF-AM","bar"))).toBeNull();});
it("rejects cross-responsibility and cross-midnight overlaps atomically",()=>{const saved=assign();expect(()=>assign(saved,"FD-VOLUNTEER-AM")).toThrow(/overlaps/);expect(saved.scheduleAssignments).toHaveLength(1);const overnight=appendScheduleAssignments(seed(),[{date:"2026-09-27",function:"Front Desk",position:"Night coverage",person:"One",personId:"one",start:"22:00",end:"08:00",location:"Apapacho",status:"DRAFT"}],()=>"night");expect(()=>assign(overnight)).toThrow(/overlaps/);});
it("does not duplicate or delete legacy rows during deterministic current-week cutover",()=>{const s=seed();s.scheduleAssignments=[{id:"legacy",date:week,function:"Front Desk",position:"Shift",person:"One",personId:"one",start:"07:00",end:"14:00",location:"Apapacho",status:"DRAFT"}];const next=ensureOperatingWeek(s,week);expect(next.scheduleAssignments).toEqual(s.scheduleAssignments);expect(responsibilityAssignments(next,operatingWeek(next,week),operatingResponsibilities[0],week)).toHaveLength(1);expect(()=>assign(next)).toThrow(/already/);});
it("an occurrence override changes only that date and prevents overlapping writes",()=>{const saved=assign(),changed=changeResponsibilityTimes(saved,week,"FD-STAFF-AM",week,"08:00","14:00");expect(changed.scheduleAssignments[0].start).toBe("08:00");expect(operatingWeek(changed,week).slots[0].start).toBe("07:00");expect(denied(saved,changed)).toBeNull();expect(operatingWeek(changed,week).overrides).toEqual({"FD-STAFF-AM:2026-09-28":{start:"08:00",end:"14:00"}});const more=assign(changed,"FD-STAFF-PM","one");expect(()=>changeResponsibilityTimes(more,week,"FD-STAFF-AM",week,"08:00","15:00")).toThrow(/overlaps/);});
it("unassigned occurrence times can be set before choosing a real person",()=>{const s=seed(),changed=changeResponsibilityTimes(s,week,"FD-VOLUNTEER-AM",week,"12:00","16:00");expect(changed.scheduleAssignments).toEqual([]);expect(denied(s,changed)).toBeNull();expect(assign(changed,"FD-VOLUNTEER-AM").scheduleAssignments[0].start).toBe("12:00");});
it.each([["SHIFT_EDIT"],["SHIFT_EDIT","SHIFT_CREATE"]])("retains existing assignment permission boundaries %j",permissions=>{const s=seed();expect(denied(s,assign(s),profile(permissions as Permission[]))).toMatch(/SHIFT_CREATE|SHIFT_ASSIGN/);});
it("rejects wrong property access and client-invented responsibility definitions",()=>{const s=seed(),after=assign(s);expect(denied(s,after,profile("ALL",["other"]))).toMatch(/property/);after.scheduleTemplateWeeks![0].slots[0].start="08:00";expect(denied(s,after)).toMatch(/canonical active template/);});
it("historical shifts and published definitions remain immutable",()=>{const s=seed();expect(()=>ensureOperatingWeek(s,"2026-09-21")).toThrow(/Historical/);const saved=assign();saved.scheduleTemplateWeeks![0].published=true;const changed=structuredClone(saved);changed.scheduleTemplateWeeks![0].slots[0].name="Rewrite";expect(denied(saved,changed)).toMatch(/immutable/);});
it("future assignment changes remain draft; live published changes stay shared without another release",()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T16:00:00Z"));const s=assign();s.scheduleStatus="PUBLISHED";s.schedulePublications={[week]:{weekStart:week,status:"PUBLISHED",publishedAt:"2026-09-28T01:00:00Z"}};s.scheduleAssignments[0].status="PUBLISHED";const changed=assign(s,"FD-STAFF-AM","two",week,s.scheduleAssignments[0].id);expect(changed.schedulePublications).toEqual(s.schedulePublications);expect(changed.scheduleAssignments[0].status).toBe("PUBLISHED");expect(denied(s,changed)).toBeNull();const future=appendScheduleAssignments(changed,[{...changed.scheduleAssignments[0],date:"2026-10-05",templateWeekId:undefined,templateSlotId:undefined,templateSeat:undefined}],()=>"future");expect(future.scheduleAssignments.find(row=>row.id==="future")?.status).toBe("DRAFT");expect(future.schedulePublications?.[week]).toEqual(s.schedulePublications[week]);});
it("future release requires all approved coverage and freezes the same canonical schedule",()=>{const s=seed();expect(()=>publishScheduleWeek(assign(s),week,"PUBLISHED","Manager")).toThrow(/requires/);for(let index=0;index<7;index++){const date=new Date("2026-09-28T12:00:00Z");date.setUTCDate(date.getUTCDate()+index);for(const [slot,person] of [["FD-STAFF-AM","one"],["FD-STAFF-PM","one"],["FD-VOLUNTEER-AM","two"],["FD-VOLUNTEER-PM","two"]]){const next=assign(s,slot,person,date.toISOString().slice(0,10));Object.assign(s,next);}}const published=publishScheduleWeek(s,week,"PUBLISHED","Manager");expect(denied(s,published)).toBeNull();expect(published.scheduleAssignments.map(row=>row.id)).toEqual(s.scheduleAssignments.map(row=>row.id));expect(published.scheduleTemplateWeeks![0].published).toBe(true);});

it("live occurrence overrides preserve release state and fixed definitions, with no new publish",()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T16:00:00Z"));const s=assign(seed(),"FD-STAFF-PM","one","2026-10-02");s.schedulePublications={[week]:{weekStart:week,status:"PUBLISHED",publishedBy:"Manager"}};s.scheduleAssignments[0].status="PUBLISHED";s.scheduleTemplateWeeks![0].published=true;const changed=changeResponsibilityTimes(s,week,"FD-STAFF-PM","2026-10-02","15:00","21:00");expect(denied(s,changed)).toBeNull();expect(changed.schedulePublications).toEqual(s.schedulePublications);expect(changed.scheduleTemplateWeeks![0].slots).toEqual(s.scheduleTemplateWeeks![0].slots);expect(changed.scheduleAssignments[0]).toMatchObject({start:"15:00",status:"PUBLISHED"});vi.setSystemTime(new Date("2026-10-12T16:00:00Z"));expect(denied(s,changed)).toMatch(/immutable/);});

it("already shared future assignment, replacement, time change and removal stay shared",()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T16:00:00Z"));const future="2026-10-05",before=seed();before.schedulePublications={[future]:{weekStart:future,status:"PUBLISHED",publishedBy:"Manager"}};
 const added=assignResponsibility(before,future,"FD-STAFF-AM",future,"one",()=>"future-row");expect(denied(before,added)).toBeNull();expect(added.scheduleTemplateWeeks![0].published).toBe(true);
 const replaced=assignResponsibility(added,future,"FD-STAFF-AM",future,"two",()=>"unused","future-row");expect(denied(added,replaced)).toBeNull();
 const changed=changeResponsibilityTimes(replaced,future,"FD-STAFF-AM",future,"08:00","14:00");expect(denied(replaced,changed)).toBeNull();
 const removed=scheduleEditedState(changed,[],new Set([future]));expect(denied(changed,removed)).toBeNull();
 for(const state of [added,replaced,changed,removed]){expect(state.schedulePublications).toEqual(before.schedulePublications);expect(state.scheduleTemplateWeeks![0].published).toBe(true);expect(state.scheduleAssignments.every(row=>row.status==="PUBLISHED")).toBe(true);}
 expect(changed.scheduleTemplateWeeks![0].slots).toEqual(operatingResponsibilities);
});
it("shared future edits still enforce permissions, overlap and historical protection",()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T16:00:00Z"));const future="2026-10-05",before=seed();before.schedulePublications={[future]:{weekStart:future,status:"PUBLISHED"}};
 const added=assignResponsibility(before,future,"FD-STAFF-AM",future,"one",()=>"future-row");expect(denied(before,added,profile(["SHIFT_CREATE","SHIFT_EDIT","SHIFT_ASSIGN"]))).toMatch(/SCHEDULE_PUBLISH|New snapshots must start unpublished/);
 expect(()=>assignResponsibility(added,future,"FD-VOLUNTEER-AM",future,"one",()=>"overlap")).toThrow(/overlaps/);
 vi.setSystemTime(new Date("2026-10-12T16:00:00Z"));const changed=structuredClone(added);changed.scheduleTemplateWeeks![0].overrides["FD-STAFF-AM:"+future]={start:"08:00",end:"14:00"};expect(denied(added,changed)).toMatch(/immutable/);
});

it("unmapped records have no operating label but still block overlapping assignments",()=>{
 const s=seed();s.scheduleAssignments=[{id:"legacy",date:week,function:"Front Desk",position:"Shift",person:"One",personId:"one",start:"08:00",end:"16:00",location:"Apapacho",status:"DRAFT"}];
 const before=structuredClone(s);
 expect(assignmentResponsibilityName(s,s.scheduleAssignments[0])).toBeNull();
 expect(()=>assign(s)).toThrow(/overlaps/);
 expect(s).toEqual(before);
});
it("matching uses exact property, department and occurrence times without altering stored rows",()=>{
 const s=seed(),snapshot=operatingWeek(s,week),slot=snapshot.slots[0];
 const row={id:"legacy",date:week,function:"Front Desk" as const,position:"Shift",person:"One",personId:"one",start:"07:00",end:"14:00",location:"Apapacho",status:"DRAFT" as const};
 s.scheduleAssignments=[row];
 expect(assignmentResponsibilityName(s,row)).toBe("FD Staff AM");
 for(const patch of [{location:"Other property"},{function:"Bar" as const},{start:"08:00"},{position:"An old named duty"}])expect(responsibilityForAssignment(snapshot,{...row,...patch})).toBeUndefined();
 expect(responsibilityAssignments(s,snapshot,slot,week)).toEqual([row]);
 expect(row.position).toBe("Shift");
});
it("the same definition mapping respects non-FD recurrence and archived definitions",()=>{
 const s=seed(),snapshot=operatingWeek(s,week);
 const slot={...snapshot.slots[0],id:"local-definition",department:"Bar" as const,name:"Defined responsibility",start:"18:00",end:"23:00",weekdays:[5],eligibleFunctions:["Bar" as const]};
 snapshot.slots=[slot];
 const row={date:"2026-10-02",function:"Bar" as const,position:slot.name,person:"Bar",personId:"bar",start:"18:00",end:"23:00",location:"Apapacho",status:"DRAFT" as const};
 expect(responsibilityForAssignment(snapshot,row)).toBe(slot);
 expect(responsibilityForAssignment(snapshot,{...row,date:"2026-10-01"})).toBeUndefined();
 expect(responsibilityForAssignment(snapshot,{...row,position:"Shift"})).toBeUndefined();
 expect(responsibilityForAssignment(snapshot,{...row,date:"2026-10-09",templateWeekId:snapshot.id,templateSlotId:slot.id})).toBeUndefined();
 slot.archived=true;expect(responsibilityForAssignment(snapshot,row)).toBeUndefined();
});
