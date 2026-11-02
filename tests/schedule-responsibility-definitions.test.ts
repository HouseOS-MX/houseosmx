import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {earliestResponsibilityWeek, latestResponsibilities, responsibilityHistory, saveResponsibilityDefinition, type ResponsibilityInput} from "@/domain/schedule-responsibility-definitions";
import {assignResponsibility, assignmentResponsibilityName, changeResponsibilityTimes, ensureOperatingWeek, operatingWeek, responsibilityAppliesOnDate, responsibilityAssignments} from "@/domain/schedule-responsibilities";
import {scheduleFunctions} from "@/domain/schedule-roster";
import {sharedToolsDenial} from "@/server/shared-tools-authorization";
import type {ToolsState} from "@/domain/tools";
import type {AccessProfile, Permission} from "@/config/access/permissions";

const property = "8335835769864192", week = "2026-10-05";
const seed = (): ToolsState => ({scheduleStatus:"DRAFT", scheduleAssignments:[], schedulePublications:{}, people:[
  {id:"person",name:"Person",active:true,functions:[...scheduleFunctions],primaryFunction:"Front Desk",phone:""}],
  calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const input = (patch:Partial<ResponsibilityInput> = {}):ResponsibilityInput => ({department:"Bar",name:"Manager defined",start:"18:00",end:"23:00",weekdays:[5,6],effectiveFrom:week,oneDay:false,active:true,...patch});
const profile = (permissions:Permission[]|"ALL"="ALL", properties=[property]):AccessProfile => ({id:"manager",label:"Manager",mode:"USER",permissions,properties});
const denied = (before:ToolsState, after:ToolsState, access=profile()) => sharedToolsDenial(before,after,access,{id:"manager",displayName:"Manager",userCode:"1"});
const add = (state=seed(), patch:Partial<ResponsibilityInput>={}) => saveResponsibilityDefinition(state,input(patch),()=>"RSP-test");
const edit = (state:ToolsState, patch:Partial<ResponsibilityInput>={}) => {
  const prior = latestResponsibilities(state).find(row=>row.responsibilityId==="RSP-test")!;
  return add(state,{responsibilityId:prior.responsibilityId,expectedRevision:prior.revision,...patch});
};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T18:00:00Z"));});
afterEach(()=>vi.useRealTimers());

it('C-SUP-02A saves an existing governed position count without introducing mandatory coverage',()=>{
 const before=seed(),request={...input(),headcount:2};
 const saved=saveResponsibilityDefinition(before,request,()=> 'RSP-two-positions');
 expect(latestResponsibilities(saved).find(row=>row.responsibilityId==='RSP-two-positions')?.slot).toMatchObject({headcount:2,required:false,severity:'INFORM'});
 expect(denied(before,saved,profile(['SCHEDULE_TEMPLATE_MANAGE']))).toBeNull();
 expect(saved.scheduleAssignments).toEqual(before.scheduleAssignments);
});
it.each([0,3,1.5])('C-SUP-02A rejects an invalid new Bar position count %s',headcount=>expect(()=>add(seed(),{headcount})).toThrow(/one or two/));
it('C-SUP-02A leaves non-Bar position policy and configuration authority unchanged',()=>{
 expect(()=>add(seed(),{department:'Front Desk',headcount:2})).toThrow(/Other departments/);
 const before=seed(),saved=add(before,{headcount:2});
 expect(denied(before,saved,profile(['SHIFT_EDIT','SHIFT_CREATE','SHIFT_ASSIGN']))).toMatch(/SCHEDULE_TEMPLATE_MANAGE/);
 const reloaded=JSON.parse(JSON.stringify(saved));expect(latestResponsibilities(reloaded).find(row=>row.responsibilityId==='RSP-test')?.slot.headcount).toBe(2);
});

it.each(scheduleFunctions)("creates %s through the common engine, with OPEN on applicable days and no other invented policy",department=>{
  const before=seed(), saved=add(before,{department}), reloaded=JSON.parse(JSON.stringify(saved)), snapshot=operatingWeek(reloaded,week),slot=snapshot.slots.at(-1)!;
  expect(denied(before,saved,profile(["SCHEDULE_TEMPLATE_MANAGE"]))).toBeNull();
  expect(slot).toMatchObject({department,name:"Manager defined",weekdays:[5,6],headcount:1,eligibleFunctions:[department],required:false,severity:"INFORM"});
  expect(responsibilityAppliesOnDate(snapshot,slot,"2026-10-09")).toBe(true);
  expect(responsibilityAppliesOnDate(snapshot,slot,"2026-10-08")).toBe(false);
  expect(responsibilityAssignments(reloaded,snapshot,slot,"2026-10-09")).toEqual([]);
  expect(snapshot.slots).toHaveLength(5);expect(operatingWeek(reloaded,"2026-09-28").slots).toHaveLength(4);
  expect(saved.scheduleAssignments).toEqual(before.scheduleAssignments);expect(saved.people).toEqual(before.people);
});
it("assignment autosaves to the same definition and survives canonical reload in both views",()=>{
  const defined=add(), saved=assignResponsibility(defined,week,"RSP-test","2026-10-09","person",()=>"assignment");
  expect(denied(defined,saved,profile(["SHIFT_EDIT","SHIFT_CREATE","SHIFT_ASSIGN"]))).toBeNull();
  const reloaded=JSON.parse(JSON.stringify(saved));expect(assignmentResponsibilityName(reloaded,reloaded.scheduleAssignments[0])).toBe("Manager defined");
  expect(responsibilityAssignments(reloaded,operatingWeek(reloaded,week),operatingWeek(reloaded,week).slots.at(-1)!,"2026-10-09")).toHaveLength(1);
  expect(reloaded.scheduleAssignments[0]).toMatchObject({position:"Manager defined",start:"18:00",end:"23:00",personId:"person"});
});
it("effective edits preserve previous definitions, assignments, publication and override history",()=>{
  const planned=assignResponsibility(add(),week,"RSP-test","2026-10-09","person",()=>"assignment");
  const before=JSON.stringify(planned),changed=edit(planned,{name:"New name",start:"17:00",weekdays:[1],effectiveFrom:"2026-10-12"});
  expect(denied(planned,changed,profile(["SCHEDULE_TEMPLATE_MANAGE"]))).toBeNull();
  expect(changed.scheduleAssignments).toEqual(planned.scheduleAssignments);expect(changed.scheduleTemplateWeeks).toEqual(planned.scheduleTemplateWeeks);
  expect(operatingWeek(changed,week).slots.at(-1)!.name).toBe("Manager defined");
  expect(operatingWeek(changed,"2026-10-12").slots.at(-1)).toMatchObject({name:"New name",start:"17:00",weekdays:[1]});
  expect(assignmentResponsibilityName(changed,changed.scheduleAssignments[0])).toBe("Manager defined");expect(JSON.stringify(planned)).toBe(before);
});
it("deactivation stops future cells without deleting definitions or historical assignments",()=>{
  const planned=assignResponsibility(add(),week,"RSP-test","2026-10-09","person",()=>"assignment"), stopped=edit(planned,{active:false,effectiveFrom:"2026-10-12"});
  expect(denied(planned,stopped)).toBeNull();expect(responsibilityHistory(stopped)).toHaveLength(responsibilityHistory(planned).length+1);
  expect(operatingWeek(stopped,week).slots).toHaveLength(5);expect(operatingWeek(stopped,"2026-10-12").slots).toHaveLength(4);
  expect(stopped.scheduleAssignments).toEqual(planned.scheduleAssignments);
});
it("future empty snapshots refresh in the same Save without touching scheduled weeks",()=>{
  const before=ensureOperatingWeek(seed(),"2026-10-12"),saved=add(before);
  expect(denied(before,saved,profile(["SCHEDULE_TEMPLATE_MANAGE"]))).toBeNull();
  expect(saved.scheduleTemplateWeeks![0].slots).toHaveLength(5);expect(saved.scheduleTemplateWeeks![0].id).toBe(before.scheduleTemplateWeeks![0].id);
});
it("already shared future weeks set a safe default and refuse an earlier recurring change",()=>{
  const before=seed();before.schedulePublications={"2026-10-05":{weekStart:week,status:"PUBLISHED"}};
  expect(earliestResponsibilityWeek(before)).toBe("2026-10-12");expect(()=>add(before)).toThrow(/2026-10-12/);
  const saved=add(before,{effectiveFrom:"2026-10-12"});expect(saved.schedulePublications).toEqual(before.schedulePublications);expect(operatingWeek(saved,week).slots).toHaveLength(4);
});
it("FD uses the same editable history and retains all four approved initial names and times",()=>{
  const before=seed(),fd=latestResponsibilities(before)[0],saved=add(before,{responsibilityId:fd.responsibilityId,expectedRevision:1,department:"Front Desk",name:fd.slot.name,start:"06:30",end:"14:00",weekdays:[0,1,2,3,4,5,6]});
  expect(denied(before,saved)).toBeNull();expect(operatingWeek(saved,"2026-09-28").slots.map(row=>[row.name,row.start,row.end])).toEqual([["FD Staff AM","07:00","14:00"],["FD Volunteer AM","11:00","16:00"],["FD Staff PM","14:00","21:00"],["FD Volunteer PM","16:00","21:00"]]);
  expect(operatingWeek(saved,week).slots[0].start).toBe("06:30");expect(operatingWeek(saved,week).slots[0].severity).toBe("BLOCK");
});
it("one-day responsibility uses the common grid only on its exact date, including overnight work",()=>{
  const before=ensureOperatingWeek(seed(),"2026-09-28"),saved=add(before,{oneDay:true,effectiveFrom:"2026-10-02",start:"22:00",end:"06:00"});
  expect(denied(before,saved,profile(["SHIFT_EDIT","SHIFT_CREATE"]))).toBeNull();
  const snapshot=operatingWeek(saved,"2026-09-28"),slot=snapshot.slots.at(-1)!;
  expect(slot.weekdays).toEqual([5]);expect(responsibilityAppliesOnDate(snapshot,slot,"2026-10-02")).toBe(true);expect(responsibilityAppliesOnDate(snapshot,slot,"2026-10-03")).toBe(false);
  expect(operatingWeek(saved,week).slots).toHaveLength(4);
  const assigned=assignResponsibility(saved,"2026-09-28",slot.id,"2026-10-02","person",()=>"assignment");
  expect(denied(saved,assigned)).toBeNull();expect(assigned.scheduleAssignments[0].endDate).toBe("2026-10-03");
  expect(()=>edit(assigned,{oneDay:true,effectiveFrom:"2026-10-02"})).toThrow(/assignments/);
});
it("adding a one-day definition to a live week retains existing shared assignments and publication",()=>{
  const before=ensureOperatingWeek(seed(),"2026-09-28");before.scheduleTemplateWeeks![0].published=true;before.schedulePublications={"2026-09-28":{weekStart:"2026-09-28",status:"PUBLISHED"}};
  const saved=add(before,{oneDay:true,effectiveFrom:"2026-10-02"});expect(denied(before,saved,profile(["SHIFT_EDIT","SHIFT_CREATE"]))).toBeNull();expect(saved.schedulePublications).toEqual(before.schedulePublications);expect(saved.scheduleTemplateWeeks![0].published).toBe(true);
});
it("occurrence override changes only that date without editing recurring setup",()=>{
  const defined=add(),changed=changeResponsibilityTimes(defined,week,"RSP-test","2026-10-09","19:00","23:00");
  expect(denied(defined,changed,profile(["SHIFT_EDIT"]))).toBeNull();expect(changed.scheduleResponsibilityDefinitions).toEqual(defined.scheduleResponsibilityDefinitions);
  expect(operatingWeek(changed,week).overrides).toEqual({"RSP-test:2026-10-09":{start:"19:00",end:"23:00"}});expect(operatingWeek(changed,"2026-10-12").overrides).toEqual({});
});
it.each<[{permissions:Permission[]}]>([[{permissions:["TOOLS_SCHEDULE"]}],[{permissions:["SHIFT_EDIT","SHIFT_CREATE","SHIFT_ASSIGN"]}]])("roster access alone cannot administer recurring setup: %j",({permissions})=>expect(denied(seed(),add(),profile(permissions))).toMatch(/SCHEDULE_TEMPLATE_MANAGE/));
it("configuration authority does not imply assignment authority",()=>{
  const defined=add(),assigned=assignResponsibility(defined,week,"RSP-test","2026-10-09","person",()=>"assignment");
  expect(denied(defined,assigned,profile(["SCHEDULE_TEMPLATE_MANAGE"]))).toMatch(/SHIFT_EDIT/);
});
it("property authority cannot transfer a definition or cross property boundaries",()=>{
  expect(denied(seed(),add(),profile("ALL",["another-property"]))).toMatch(/property/);
  const next=add();next.scheduleResponsibilityDefinitions![0].propertyId="another-property";expect(denied(seed(),next)).toMatch(/property/);
});
it.each(["headcount","eligibleFunctions","severity","order","eligibleStaffType","extra"])("minimal setup cannot forge additional policy field %s",field=>{
  const next=add();(next.scheduleResponsibilityDefinitions![0].slot as any)[field]=field==="headcount"?3:field==="eligibleFunctions"?["Front Desk"]:field==="severity"?"BLOCK":field==="order"?0:field==="eligibleStaffType"?"VOLUNTEER":"forged";
  expect(denied(seed(),next)).toMatch(field==="headcount"?/one or two/:/canonical/);
});
it("configuration Save cannot bundle assignments, People or publication changes",()=>{
  for(const field of ["scheduleAssignments","people","schedulePublications"]){const next=add();(next as any)[field]=field==="schedulePublications"?{[week]:{status:"PUBLISHED"}}:[];
    if(field==="scheduleAssignments")next.scheduleAssignments=[{id:"forged"} as any];
    expect(denied(seed(),next)).toMatch(/setup cannot change/);
  }
});
it("history, duplicate IDs, stale edits and retroactive changes fail closed",()=>{
  const defined=add();expect(()=>edit(defined,{expectedRevision:0})).toThrow(/changed/);
  expect(()=>edit(defined,{effectiveFrom:"2026-09-28"})).toThrow(/Monday/);
  expect(()=>add(defined)).toThrow(/new active/);
  const changed=structuredClone(edit(defined,{effectiveFrom:"2026-10-12"}));changed.scheduleResponsibilityDefinitions![0].slot.name="rewritten";expect(denied(defined,changed)).toMatch(/history/);
  const removed={...defined,scheduleResponsibilityDefinitions:[]};expect(denied(defined,removed)).toMatch(/history/);
});
it("duplicate names are rejected across future effective boundaries",()=>{
  const defined=add();expect(()=>saveResponsibilityDefinition(defined,input(),()=>"RSP-other")).toThrow(/distinct/);
});
it("a client cannot forge an operating snapshot without the matching authorized definition history",()=>{
  const before=ensureOperatingWeek(seed(),week),after=structuredClone(before);
  after.scheduleTemplateWeeks![0].slots.push({...after.scheduleTemplateWeeks![0].slots[0],id:"invented",department:"Bar",name:"Invented",eligibleFunctions:["Bar"]});
  expect(denied(before,after)).toMatch(/canonical active template/);
});
it("reordering unchanged configuration fields cannot confer permission to rewrite a published snapshot",()=>{
  const before=add();const snapshot=operatingWeek(before,week);snapshot.templateId="old-definition";snapshot.templateName="Previous operating definition";snapshot.published=true;before.scheduleTemplateWeeks=[snapshot];
  const after=structuredClone(before),definition=after.scheduleResponsibilityDefinitions![0];
  after.scheduleResponsibilityDefinitions=[{slot:definition.slot,...Object.fromEntries(Object.entries(definition).filter(([key])=>key!=="slot"))} as any];
  after.scheduleTemplateWeeks![0]={...operatingWeek({...before,scheduleTemplateWeeks:[]},week),id:snapshot.id,published:true};
  expect(denied(before,after,profile([]))).toMatch(/history is immutable/);
});
it("recurring setup cannot overwrite occurrence exceptions or previous published snapshots",()=>{
  const prior=ensureOperatingWeek(seed(),"2026-09-28");prior.scheduleTemplateWeeks![0].overrides={"FD-STAFF-AM:2026-10-02":{start:"08:00",end:"14:00"}};
  prior.scheduleTemplateWeeks![0].published=true;prior.schedulePublications={"2026-09-28":{weekStart:"2026-09-28",status:"PUBLISHED"}};
  const saved=add(prior);expect(saved.scheduleTemplateWeeks).toEqual(prior.scheduleTemplateWeeks);expect(saved.schedulePublications).toEqual(prior.schedulePublications);
  const forged=structuredClone(saved);forged.scheduleTemplateWeeks![0].overrides={};expect(denied(prior,forged)).toMatch(/canonical definition/);
});
it("one-day edit/delete authority is separate and cannot transfer to recurrence or another date",()=>{
  const before=add(seed(),{oneDay:true,effectiveFrom:"2026-10-02"});
  const stopped=edit(before,{oneDay:true,effectiveFrom:"2026-10-02",active:false});
  expect(denied(before,stopped,profile(["SHIFT_EDIT"]))).toMatch(/SHIFT_DELETE/);
  expect(denied(before,stopped,profile(["SHIFT_EDIT","SHIFT_DELETE"]))).toBeNull();
  expect(()=>edit(before,{oneDay:false})).toThrow(/recurrence/);expect(()=>edit(before,{oneDay:true,effectiveFrom:"2026-10-03"})).toThrow(/retain their date/);
});
it.each([{effectiveFrom:"2026-10-06"},{weekdays:[]},{start:"25:00"},{name:" "},{effectiveFrom:"2026-02-30"}])("invalid setup is rejected without partial changes: %j",patch=>{
  const before=seed(),original=JSON.stringify(before);expect(()=>add(before,patch)).toThrow();expect(JSON.stringify(before)).toBe(original);
});
