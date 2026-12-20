import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import SchedulePage from "@/app/tools/schedule/page";
import {saveResponsibilityDefinition} from "@/domain/schedule-responsibility-definitions";
import {operatingWeek} from "@/domain/schedule-responsibilities";
const mocks=vi.hoisted(()=>({startWeek:vi.fn(),clearWeek:vi.fn(),saveDefinition:vi.fn(),definitions:[] as any[],assign:vi.fn(),times:vi.fn(),add:vi.fn(),batch:vi.fn(),publish:vi.fn(),update:vi.fn(),remove:vi.fn(),permissions:"ALL" as string|string[],rows:[] as any[],publications:{} as Record<string,any>,weeks:[] as any[]}));
vi.mock("@/components/ToolsNav",()=>({ToolsNav:()=>null}));
vi.mock("@/components/Primitives",()=>({PageHeader:()=>null}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:{permissions:mocks.permissions,properties:["8335835769864192"]},user:{displayName:"Test"}})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:{scheduleResponsibilityDefinitions:mocks.definitions,scheduleAssignments:mocks.rows,schedulePublications:mocks.publications,scheduleTemplateWeeks:mocks.weeks,people:[{id:"p1",name:"Real Worker",phone:"",active:true,functions:["Front Desk"],primaryFunction:"Front Desk"},{id:"bar",name:"Bar Worker",phone:"",active:true,functions:["Bar"],primaryFunction:"Bar"}]},sync:{revision:1,status:"SYNCED"},startScheduleWeek:mocks.startWeek,clearScheduleWeek:mocks.clearWeek,saveResponsibilityDefinition:mocks.saveDefinition,assignResponsibility:mocks.assign,changeResponsibilityTimes:mocks.times,addScheduleAssignment:mocks.add,addScheduleAssignments:mocks.batch,setScheduleWeekStatus:mocks.publish,updateScheduleAssignment:mocks.update,removeScheduleAssignment:mocks.remove})}));
let view:ReactTestRenderer;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const button=(label:string)=>view.root.findAllByType("button").find(node=>text(node).includes(label))!;
const resetRow=(date:string,id=date)=>({id,date,function:'Front Desk',position:'Shift',person:'Real Worker',personId:'p1',start:'07:00',end:'14:00',location:'Apapacho',status:'PUBLISHED'});
beforeEach(async()=>{mocks.rows=[];mocks.definitions=[];mocks.publications={};mocks.weeks=[];mocks.permissions="ALL";for(const fn of [mocks.startWeek,mocks.clearWeek,mocks.saveDefinition,mocks.assign,mocks.times,mocks.add,mocks.batch,mocks.publish,mocks.update,mocks.remove])fn.mockReset().mockResolvedValue(undefined);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({events:[]})));vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T18:00:00Z"));await act(async()=>{view=create(createElement(SchedulePage))});});
afterEach(async()=>{await act(async()=>view.unmount());vi.useRealTimers();vi.unstubAllGlobals()});
it('C-SUP-01 makes past dates read only inside the current week while today and future stay editable',async()=>{
 vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));mocks.rows=[{...resetRow('2026-10-19'),position:'FD Staff AM'}];
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});
 expect(view.root.findByProps({'aria-label':'Assign FD Staff PM 2026-10-19'}).props.disabled).toBe(true);
 expect(view.root.findByProps({'aria-label':'Adjust FD Staff AM 2026-10-19 times'}).props.disabled).toBe(true);
 expect(view.root.findByProps({'aria-label':'Assign FD Staff AM 2026-10-20'}).props.disabled).toBe(false);
 expect(view.root.findByProps({'aria-label':'Assign FD Staff AM 2026-10-21'}).props.disabled).toBe(false);
 expect(text(view.root)).toContain('Past dates are read only');expect(mocks.assign).not.toHaveBeenCalled();
 await act(async()=>button('By person').props.onClick());await act(async()=>view.root.findAllByProps({className:'responsibility-person'})[0].props.onClick());
 expect(text(view.root.findByProps({'aria-label':'Assignment details'}))).toContain('Historical assignment · read only');
 expect(view.root.findByProps({'aria-label':'Assignment details'}).findAllByType('input')).toHaveLength(0);
});
it('C-SUP-01 clear lists selected and protected rows and explains all-department scope before confirmation',async()=>{
 vi.setSystemTime(new Date('2026-10-20T18:00:00Z'));mocks.rows=[resetRow('2026-10-19'),resetRow('2026-10-20'),{...resetRow('2026-10-22'),function:'Bar',person:'Bar Worker'}, {...resetRow('2026-10-23'),status:'ARCHIVED'}];
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await act(async()=>button('Front Desk').props.onClick());expect(button('Clear This Week').props.disabled).toBe(true);expect(text(view.root)).toContain('Select All House');await act(async()=>button('All House').props.onClick());await act(async()=>button('Clear This Week').props.onClick());
 const dialog=view.root.findByProps({'aria-label':'Clear This Week confirmation'});
 expect(text(dialog)).toContain('Dates eligible for removal: 2026-10-20');expect(text(dialog)).toContain('All House staffing');expect(text(dialog)).toContain('2 assignments to clear');
 expect(text(dialog.findByProps({'aria-label':'Protected assignments'}))).toContain('2026-10-19');expect(text(dialog.findByProps({'aria-label':'Protected assignments'}))).toContain('ARCHIVED');
 expect(dialog.findByProps({'aria-label':'Assignments to remove'}).findAllByType('li')).toHaveLength(2);expect(mocks.clearWeek).not.toHaveBeenCalled();
});
it('previews published reset, warns explicitly, cancels without saving and confirms into a persistent draft',async()=>{
 vi.setSystemTime(new Date('2026-10-16T18:00:00Z'));mocks.rows=[resetRow('2026-10-19'),resetRow('2026-10-20')];mocks.publications={'2026-10-19':{weekStart:'2026-10-19',status:'PUBLISHED'}};
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await act(async()=>button('Next →').props.onClick());
 await act(async()=>button('Clear This Week').props.onClick());const dialog=()=>view.root.findByProps({'aria-label':'Clear This Week confirmation'});
 expect(text(dialog())).toContain('2026-10-19 – 2026-10-25');expect(text(dialog())).toContain('2 assignments to clear');expect(text(dialog())).toContain('Departments: Front Desk');expect(text(dialog())).toContain('Published staff assignments dated today or later will be removed');expect(text(dialog())).toContain('Resulting coverage gaps');expect(button('Confirm Clear This Week').props.disabled).toBe(false);
 await act(async()=>button('Cancel').props.onClick());expect(mocks.clearWeek).not.toHaveBeenCalled();expect(view.root.findAllByProps({'role':'dialog'})).toHaveLength(0);
 mocks.clearWeek.mockImplementation(async(week:string)=>{mocks.rows=[];mocks.publications[week]={weekStart:week,status:'DRAFT'}});
 await act(async()=>button('Clear This Week').props.onClick());await act(async()=>button('Confirm Clear This Week').props.onClick());
 expect(mocks.clearWeek).toHaveBeenCalledWith('2026-10-19',expect.objectContaining({assignments:expect.any(Array),publication:{weekStart:'2026-10-19',status:'PUBLISHED'}}));expect(text(view.root)).toContain('Selected week reset · saved as DRAFT');
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await act(async()=>button('Next →').props.onClick());expect(text(view.root)).toContain('Not yet shared');expect(text(view.root)).not.toContain('Shared with team');expect(mocks.startWeek).not.toHaveBeenCalled();
});
it('shows the preserved past-assignment count when clearing the current published week',async()=>{
 vi.setSystemTime(new Date('2026-10-16T18:00:00Z'));mocks.rows=[resetRow('2026-10-15'),resetRow('2026-10-16')];mocks.publications={'2026-10-12':{weekStart:'2026-10-12',status:'PUBLISHED'}};
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await act(async()=>button('Clear This Week').props.onClick());const dialog=view.root.findByProps({'aria-label':'Clear This Week confirmation'});
 expect(text(dialog)).toContain('1 assignments to clear');expect(text(dialog)).toContain('1 past-dated or archived assignments will be preserved');expect(button('Confirm Clear This Week').props.disabled).toBe(false);expect(mocks.clearWeek).not.toHaveBeenCalled();
});
it("an empty department offers minimal setup; one Save shows its OPEN column in the effective week and after reload",async()=>{
 await act(async()=>button("Bar").props.onClick());
 expect(button("+ Add responsibility")).toBeTruthy();await act(async()=>button("+ Add responsibility").props.onClick());
 expect(view.root.findAllByType("select")).toHaveLength(0);expect(text(view.root)).not.toMatch(/Headcount|Apply|Reapply|Version/);
 for(const [label,value] of [["Responsibility name","Real operating definition"],["Responsibility start","18:00"],["Responsibility end","23:00"]])await act(async()=>view.root.findByProps({"aria-label":label}).props.onChange({target:{value}}));
 expect(view.root.findByProps({"aria-label":"Responsibility effective from"}).props.value).toBe("2026-10-05");
 mocks.saveDefinition.mockImplementation(async input=>{const next=saveResponsibilityDefinition({scheduleAssignments:mocks.rows,scheduleTemplateWeeks:mocks.weeks,schedulePublications:mocks.publications,scheduleResponsibilityDefinitions:mocks.definitions} as any,input,()=>"RSP-ui");mocks.definitions=JSON.parse(JSON.stringify(next.scheduleResponsibilityDefinitions));mocks.weeks=next.scheduleTemplateWeeks??[];});
 await act(async()=>view.root.findByType("form").props.onSubmit({preventDefault(){}}));
 expect(mocks.saveDefinition).toHaveBeenCalledTimes(1);expect(text(view.root)).toMatch(/Real operating definition saved · from 2026-10-05/);
 expect(view.root.findAllByProps({"aria-label":"Assign Real operating definition 2026-10-05"})).toHaveLength(1);expect(view.root.findAllByProps({className:"responsibility-open"}).filter(node=>text(node)==="+ Add shift"&&node.props["aria-label"]?.startsWith("Assign "))).toHaveLength(7);expect(view.root.findAllByType('button').filter(node=>text(node)==='+ Add shift'&&node.props['aria-label']?.startsWith('Add shift '))).toHaveLength(14);
 await act(async()=>view.root.findByProps({"aria-label":"Assign Real operating definition 2026-10-05"}).props.onClick());await act(async()=>view.root.findByProps({"aria-label":"Real operating definition 2026-10-05 person"}).props.onChange({target:{value:"bar"}}));
 expect(mocks.assign).toHaveBeenCalledWith("2026-10-05","RSP-ui","2026-10-05","bar",undefined);expect(mocks.publish).not.toHaveBeenCalled();
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await act(async()=>button("Next →").props.onClick());await act(async()=>button("Bar").props.onClick());
 expect(view.root.findAllByProps({"aria-label":"Assign Real operating definition 2026-10-05"})).toHaveLength(1);
});
it("recurring setup uses separate permission from assignment editing and is hidden from ordinary staff",async()=>{
 mocks.permissions=["TOOLS_SCHEDULE","SHIFT_EDIT","SHIFT_CREATE","SHIFT_ASSIGN"];await act(async()=>view.update(createElement(SchedulePage)));await act(async()=>button("Bar").props.onClick());
 expect(button("+ Add responsibility")).toBeUndefined();expect(button("+ One-day responsibility")).toBeTruthy();
 mocks.permissions=["TOOLS_SCHEDULE"];await act(async()=>view.update(createElement(SchedulePage)));expect(view.root.findAllByProps({"aria-label":"Responsibility setup"})).toHaveLength(0);
 mocks.permissions=["TOOLS_SCHEDULE","SCHEDULE_TEMPLATE_MANAGE"];await act(async()=>view.update(createElement(SchedulePage)));expect(button("+ Add responsibility")).toBeTruthy();expect(button("+ One-day responsibility")).toBeUndefined();
});
it("Front Desk Edit and Deactivate share a simple effective-date form without changing approved times on open",async()=>{
 await act(async()=>button("Front Desk").props.onClick());await act(async()=>button("Edit responsibilities").props.onClick());await act(async()=>button("Edit FD Staff AM").props.onClick());
 expect(view.root.findByProps({"aria-label":"Responsibility start"}).props.value).toBe("07:00");expect(view.root.findByProps({"aria-label":"Responsibility end"}).props.value).toBe("14:00");expect(mocks.saveDefinition).not.toHaveBeenCalled();
 await act(async()=>button("Cancel").props.onClick());await act(async()=>button("Edit responsibilities").props.onClick());await act(async()=>button("Deactivate FD Staff AM").props.onClick());await act(async()=>view.root.findByType("form").props.onSubmit({preventDefault(){}}));
 expect(mocks.saveDefinition).toHaveBeenCalledWith(expect.objectContaining({responsibilityId:"FD-STAFF-AM",expectedRevision:1,active:false,effectiveFrom:"2026-10-05"}));
});
it("failed configuration persists visibly with the entered form intact and no success claim",async()=>{
 await act(async()=>button("Bar").props.onClick());await act(async()=>button("+ Add responsibility").props.onClick());
 mocks.saveDefinition.mockRejectedValueOnce(new Error("Conflict: refresh before saving"));await act(async()=>view.root.findByType("form").props.onSubmit({preventDefault(){}}));
 expect(view.root.findByType("form")).toBeTruthy();expect(view.root.findAllByProps({role:"alert"}).map(text).join(" ")).toMatch(/Not saved · Conflict/);expect(view.root.findAllByProps({className:"schedule-notice"})).toHaveLength(0);expect(view.root.findAllByProps({role:"status"}).map(text).join(" ")).not.toMatch(/Saved · confirmed|Saved after checking|saved to the shared schedule/i);
});
it("one-day setup has a date and no weekday recurrence, then saves once",async()=>{
 await act(async()=>button("Bar").props.onClick());await act(async()=>button("+ One-day responsibility").props.onClick());expect(view.root.findAllByType("fieldset")).toHaveLength(0);
 for(const [label,value] of [["Responsibility name","One day only"],["Responsibility start","22:00"],["Responsibility end","06:00"]])await act(async()=>view.root.findByProps({"aria-label":label}).props.onChange({target:{value}}));
 await act(async()=>view.root.findByType("form").props.onSubmit({preventDefault(){}}));expect(mocks.saveDefinition).toHaveBeenCalledWith(expect.objectContaining({oneDay:true,effectiveFrom:"2026-10-01",name:"One day only"}));expect(mocks.publish).not.toHaveBeenCalled();
});
it("opens one board with the four correct responsibilities and no template administration",()=>{expect(view.root.findAllByType("table")).toHaveLength(1);expect(text(view.root)).toMatch(/FD Staff AM07:00–14:00.*FD Volunteer AM11:00–16:00.*FD Staff PM14:00–21:00.*FD Volunteer PM16:00–21:00/);expect(text(view.root)).not.toMatch(/Apply template|Reapply|Duplicate template|Archive template|Custom & other shifts/);expect(view.root.findAllByProps({role:"alert"})).toHaveLength(0);expect(view.root.findAllByProps({className:"responsibility-open"}).filter(node=>text(node)==="+ Add shift"&&node.props["aria-label"]?.startsWith("Assign "))).toHaveLength(28);expect(view.root.findAllByType('button').filter(node=>text(node)==='+ Add shift'&&node.props['aria-label']?.startsWith('Add shift '))).toHaveLength(16);});
it("choosing a real person immediately calls the canonical assignment command with no Save",async()=>{await act(async()=>view.root.findByProps({"aria-label":"Assign FD Volunteer AM 2026-10-02"}).props.onClick());const select=view.root.findByProps({"aria-label":"FD Volunteer AM 2026-10-02 person"});expect(select.findAllByType("option").find(row=>row.props.value==="p1")!.props.disabled).toBe(false);expect(select.findAllByType("option").find(row=>row.props.value==="bar")).toBeUndefined();expect(text(view.root.findByProps({"aria-label":"FD Volunteer AM 2026-10-02 person exclusions"}))).toContain("Bar Worker · Requires Front Desk function");await act(async()=>select.props.onChange({target:{value:"p1"}}));expect(mocks.assign).toHaveBeenCalledWith("2026-09-28","FD-VOLUNTEER-AM","2026-10-02","p1",undefined);expect(view.root.findAllByProps({role:"status"}).map(text).join(" ")).toMatch(/saved to the draft/);expect(button("Save")).toBeUndefined();expect(mocks.publish).not.toHaveBeenCalled();});
it("keeps failed persistence visible and does not claim success",async()=>{mocks.assign.mockRejectedValueOnce(new Error("Overlap: nothing saved"));await act(async()=>view.root.findByProps({"aria-label":"Assign FD Staff AM 2026-10-02"}).props.onClick());await act(async()=>view.root.findByProps({"aria-label":"FD Staff AM 2026-10-02 person"}).props.onChange({target:{value:"p1"}}));expect(view.root.findAllByProps({role:"alert"}).map(text).join(" ")).toMatch(/Not saved.*Overlap/);expect(view.root.findAllByProps({className:"schedule-notice"})).toHaveLength(0);expect(view.root.findAllByProps({role:"status"}).map(text).join(" ")).not.toMatch(/Saved · confirmed|Saved after checking|saved to the shared schedule/i);});
it("keeps coverage calm until the single release action; incomplete future schedule is not shared",async()=>{expect(view.root.findByProps({className:"responsibility-publish-check"}).props.open).toBe(false);await act(async()=>button("Share with team").props.onClick());expect(mocks.publish).not.toHaveBeenCalled();expect(view.root.findByProps({className:"responsibility-publish-check"}).props.open).toBe(true);});
it("the People view reads the same canonical assignment and edits it directly",async()=>{mocks.rows=[{id:"canonical",date:"2026-10-02",function:"Front Desk",position:"FD Staff AM",person:"Real Worker",personId:"p1",start:"07:00",end:"14:00",location:"Apapacho",status:"DRAFT"}];await act(async()=>view.update(createElement(SchedulePage)));await act(async()=>button("By person").props.onClick());expect(view.root.findAllByType("table")).toHaveLength(1);expect(text(view.root.findByProps({"aria-label":"People schedule"}))).toMatch(/Real Worker.*FD Staff AM/);await act(async()=>button("FD Staff AM").props.onClick());expect(view.root.findByProps({"aria-label":"Assignment details"})).toBeTruthy();await act(async()=>button("Remove person").props.onClick());expect(mocks.remove).toHaveBeenCalledWith("canonical");expect(mocks.publish).not.toHaveBeenCalled();});
it("saves both shift times together without writing on blur",async()=>{
 await act(async()=>view.root.findByProps({"aria-label":"Adjust FD Staff PM 2026-10-02 times"}).props.onClick());
 for(const [name,value] of [["start","15:00"],["end","22:00"]]){
  const field=view.root.findByProps({"aria-label":"FD Staff PM 2026-10-02 "+name});
  await act(async()=>field.props.onChange({target:{value}}));
  expect(field.props.onBlur).toBeUndefined();
  expect(mocks.times).not.toHaveBeenCalled();
 }
 await act(async()=>view.root.findByProps({className:"responsibility-times"}).props.onSubmit({preventDefault(){}}));
 expect(mocks.times).toHaveBeenCalledTimes(1);
 expect(mocks.times).toHaveBeenCalledWith("2026-09-28","FD-STAFF-PM","2026-10-02","15:00","22:00");
});
it("read-only access exposes no scheduling writes or share action",async()=>{mocks.permissions=["TOOLS_SCHEDULE"];await act(async()=>view.update(createElement(SchedulePage)));expect(view.root.findByProps({"aria-label":"Assign FD Staff AM 2026-10-02"}).props.disabled).toBe(true);expect(button("Share with team")).toBeUndefined();expect(button("Exception responsibility")).toBeUndefined();});
it("By person resolves a matching legacy shift to the exact approved responsibility without rewriting it",async()=>{const legacy={id:"legacy",date:"2026-10-02",function:"Front Desk",position:"Shift",person:"Real Worker",personId:"p1",start:"07:00",end:"14:00",location:"Apapacho",status:"DRAFT"};mocks.rows=[legacy];await act(async()=>view.update(createElement(SchedulePage)));await act(async()=>button("By person").props.onClick());expect(text(view.root.findByProps({"aria-label":"People schedule"}))).toMatch(/FD Staff AM07:00–14:00Front Desk · Apapacho/);expect(legacy.position).toBe("Shift");expect(mocks.update).not.toHaveBeenCalled();});
it("staff see duties, times and location without draft or management controls",async()=>{mocks.permissions=["TOOLS_SCHEDULE"];mocks.rows=[{id:"row",date:"2026-10-02",function:"Front Desk",position:"FD Staff AM",person:"Real Worker",personId:"p1",start:"07:00",end:"14:00",location:"Apapacho",status:"PUBLISHED"}];await act(async()=>view.update(createElement(SchedulePage)));expect(text(view.root)).not.toMatch(/Not yet shared|Copy previous|Coverage before sharing|canonical|type not classified/);await act(async()=>button("By person").props.onClick());await act(async()=>button("FD Staff AM").props.onClick());expect(text(view.root.findByProps({"aria-label":"Assignment details"}))).toMatch(/Real Worker · Front Desk · Apapacho · 07:00–14:00/);expect(view.root.findByProps({"aria-label":"Assignment details"}).findAllByType("input")).toHaveLength(0);});
it("already shared future weeks do not show another release action",async()=>{mocks.publications={"2026-10-05":{weekStart:"2026-10-05",status:"PUBLISHED"}};await act(async()=>view.update(createElement(SchedulePage)));await act(async()=>button("Next →").props.onClick());expect(text(view.root)).toMatch(/Shared with team/);expect(button("Share with team")).toBeUndefined();expect(view.root.findAllByProps({className:"responsibility-publish-check"})).toHaveLength(0);});
it("past operating weeks are read-only and preserve recorded assignments",async()=>{vi.setSystemTime(new Date("2026-10-08T18:00:00Z"));await act(async()=>view.update(createElement(SchedulePage)));expect(view.root.findAllByProps({"aria-label":"Assign FD Staff AM 2026-10-02"})).toHaveLength(0);expect(button("Share with team")).toBeUndefined();});

it.each(["All House","Front Desk","Bar","Housekeeping","Night","Activities","Maintenance","Management"])("excludes unmapped rows in both current operating views for %s without deleting them",async department=>{
 mocks.rows=["Front Desk","Bar","Cleaning","Night","Activities","Maintenance","Management"].map((fn,index)=>({id:"old-"+index,date:"2026-10-02",function:fn,position:index%2?"Named legacy duty":"Shift",person:"Legacy person",personId:index?"bar":"p1",start:"08:00",end:"16:00",location:"Apapacho",status:"DRAFT"}));
 const before=JSON.stringify(mocks.rows);
 await act(async()=>view.update(createElement(SchedulePage)));
 await act(async()=>button(department).props.onClick());
 if(!["All House","Activities"].includes(department))expect(text(view.root.findByProps({"aria-label":"Responsibility schedule"}))).not.toMatch(/Recorded duty|Named legacy duty|Legacy person|08:00–16:00/);
 expect(view.root.findAllByProps({scope:"colgroup"}).map(text)).toEqual(department==="All House"?["Front Desk","Bar","Maintenance","Activities","Night"]:department==="Front Desk"?["Front Desk"]:department==="Bar"?["Bar"]:["Activities","Maintenance","Night"].includes(department)?[department]:[]);
 if(department==="Bar")expect(view.root.findAllByProps({scope:"col"}).map(text).filter(value=>value!=="Date")).toEqual(["Bar opening coverageHours not set","Bar volunteer coverageHours not set"]);
 if(!["All House","Front Desk","Bar","Maintenance","Activities","Night"].includes(department))expect(text(view.root)).toMatch(/No operating responsibilities defined/);
 await act(async()=>button("By person").props.onClick());
 if(!["All House","Activities"].includes(department))expect(text(view.root.findByProps({"aria-label":"People schedule"}))).not.toMatch(/Recorded duty|Named legacy duty|Legacy person/);
 expect(JSON.stringify(mocks.rows)).toBe(before);
 expect(mocks.update).not.toHaveBeenCalled();expect(mocks.remove).not.toHaveBeenCalled();
});
it("named old assignments cannot become department columns and no unbacked exception can be created",async()=>{
 mocks.rows=[{id:"bar",date:"2026-10-02",function:"Bar",position:"Evening bar",person:"Bar Worker",personId:"bar",start:"18:00",end:"23:00",location:"Apapacho",status:"DRAFT"}];
 await act(async()=>view.update(createElement(SchedulePage)));
 expect(view.root.findAllByProps({scope:"colgroup"}).map(text)).toEqual(["Front Desk","Bar","Maintenance","Activities","Night"]);
 expect(text(view.root.findByProps({'aria-label':'Responsibility schedule'}))).not.toContain('Evening bar');
 expect(text(view.root)).not.toMatch(/Exception responsibility|Add responsibility|Smoothie/);
 expect(text(view.root.findByProps({'aria-label':'Other saved assignments'}))).toContain('Evening bar');
 expect(view.root.findByProps({'aria-label':'Other saved assignments'}).findAllByType('button')).toHaveLength(0);
});
it("uses the same renderer and immediate assignment command for a supplied department definition, respecting its recurrence",async()=>{
 // Local renderer fixture only: no new operating definition is added to Production configuration.
 const snapshot=operatingWeek({scheduleTemplateWeeks:[]},"2026-09-28");
 snapshot.slots.push({...snapshot.slots[0],id:"defined-bar",department:"Bar",name:"Defined responsibility",start:"18:00",end:"23:00",weekdays:[5],headcount:2,eligibleFunctions:["Bar"],order:4});
 mocks.weeks=[snapshot];
 await act(async()=>view.update(createElement(SchedulePage)));
 expect(view.root.findAllByProps({scope:"colgroup"}).map(text)).toEqual(["Front Desk","Bar","Maintenance","Activities","Night"]);
 expect(view.root.findAllByProps({scope:"colgroup"}).map(row=>row.props.colSpan)).toEqual([4,3,1,1,1]);
 expect(view.root.findAllByProps({"aria-label":"Assign Defined responsibility 2026-10-01"})).toHaveLength(0);
 await act(async()=>view.root.findByProps({"aria-label":"Assign Defined responsibility 2026-10-02"}).props.onClick());
 await act(async()=>view.root.findByProps({"aria-label":"Defined responsibility 2026-10-02 person"}).props.onChange({target:{value:"bar"}}));
 expect(mocks.assign).toHaveBeenCalledWith("2026-09-28","defined-bar","2026-10-02","bar",undefined);
 expect(button("Save")).toBeUndefined();
});
it("replacement in a defined responsibility autosaves with the original assignment ID",async()=>{
 mocks.rows=[{id:"existing",date:"2026-10-02",function:"Front Desk",position:"Shift",person:"Real Worker",personId:"p1",start:"07:00",end:"14:00",location:"Apapacho",status:"DRAFT"}];
 await act(async()=>view.update(createElement(SchedulePage)));
 await act(async()=>view.root.findByProps({"aria-label":"Change Real Worker FD Staff AM 2026-10-02"}).props.onClick());
 await act(async()=>view.root.findByProps({"aria-label":"FD Staff AM 2026-10-02 person"}).props.onChange({target:{value:"p1"}}));
 expect(mocks.assign).toHaveBeenCalledWith("2026-09-28","FD-STAFF-AM","2026-10-02","p1","existing");
 expect(mocks.publish).not.toHaveBeenCalled();
});
it("copies only rows that will be visible in the target responsibility model",async()=>{
 mocks.rows=[{id:"match",date:"2026-09-25",function:"Front Desk",position:"Shift",person:"Real Worker",personId:"p1",start:"07:00",end:"14:00",location:"Apapacho",status:"PUBLISHED"},{id:"unmapped",date:"2026-09-25",function:"Bar",position:"Evening bar",person:"Bar Worker",personId:"bar",start:"18:00",end:"23:00",location:"Apapacho",status:"PUBLISHED"}];
 const before=JSON.stringify(mocks.rows);
 await act(async()=>view.update(createElement(SchedulePage)));
 await act(async()=>button("Copy previous week · All House").props.onClick());
 expect(mocks.batch).toHaveBeenCalledWith([expect.objectContaining({date:"2026-10-02",function:"Front Desk",start:"07:00",end:"14:00"})]);
 expect(JSON.stringify(mocks.rows)).toBe(before);
});
it("retains every old assignment in a separate read-only historical view with its stored label",async()=>{
 mocks.rows=[{id:"archive",date:"2026-09-25",function:"Bar",position:"Shift",person:"Bar Worker",personId:"bar",start:"13:00",end:"20:00",location:"Apapacho",status:"PUBLISHED"}];
 const before=JSON.stringify(mocks.rows);
 await act(async()=>view.update(createElement(SchedulePage)));
 await act(async()=>button("← Previous").props.onClick());
 expect(text(view.root.findByProps({"aria-label":"Historical assignments"}))).toMatch(/Historical assignments · read only.*Bar Worker.*Shift13:00–20:00Bar · Apapacho/);
 expect(text(view.root)).not.toMatch(/Recorded duty|Share with team|Copy previous week/);
 await act(async()=>button("Shift").props.onClick());
 expect(view.root.findByProps({"aria-label":"Assignment details"}).findAllByType("input")).toHaveLength(0);
 expect(JSON.stringify(mocks.rows)).toBe(before);
});

it.each([
 ["Activities","Tour","Zócalo","Zócalo · Tour"],
 ["Activities","Event","Rally","Rally · Event"],
 ["Bar","Terrace","","Terrace 3"],
 ["Front Desk","Check-in","Party","Party · Check-in"]
])("creates a dated %s %s post without touching the Calendar or existing shifts",async(dept,duty,name,title)=>{
 await act(async()=>button(dept).props.onClick());
 await act(async()=>button("+ Event or terrace shift").props.onClick());
 const fields=[["Shift duty",duty],["Event name",name],["Responsibility start","15:00"],["Responsibility end","20:00"],["Responsibility effective from","2026-10-02"]];
 if(duty==="Terrace")fields.push(["Terrace post","3"]);
 for(const [label,value] of fields)await act(async()=>view.root.findByProps({"aria-label":label}).props.onChange({target:{value}}));
 expect(mocks.saveDefinition).not.toHaveBeenCalled();
 mocks.saveDefinition.mockImplementation(async input=>{
  const next=saveResponsibilityDefinition({scheduleAssignments:mocks.rows,scheduleTemplateWeeks:mocks.weeks,schedulePublications:mocks.publications,scheduleResponsibilityDefinitions:mocks.definitions} as any,input,()=>"RSP-extra");
  mocks.definitions=JSON.parse(JSON.stringify(next.scheduleResponsibilityDefinitions));
 });
 await act(async()=>view.root.findByType("form").props.onSubmit({preventDefault(){}}));
 expect(mocks.definitions).toMatchObject([{oneDay:true,effectiveFrom:"2026-10-02",slot:{name:title+" · Oct 2",department:dept,start:"15:00",end:"20:00"}}]);
 expect(view.root.findAllByProps({"aria-label":"Assign "+title+" · Oct 2 2026-10-02"})).toHaveLength(1);
 expect(mocks.rows).toHaveLength(0);
 expect(mocks.publish).not.toHaveBeenCalled();
});
