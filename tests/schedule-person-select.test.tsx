import React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {SchedulePersonSelect} from "@/components/SchedulePersonSelect";
import {responsibilityEligibility} from "@/domain/schedule-responsibilities";
import {operatingResponsibilities} from "@/config/operations/schedule-responsibilities";
import type {RosterPerson,ToolsState} from "@/domain/tools";

const person=(id:string,name:string,patch:Partial<RosterPerson>={}):RosterPerson=>({id,name,active:true,primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",...patch});
const people=[person("z","Zeta",{staffType:"STAFF"}),person("a","Alpha"),person("former","Former",{active:false}),person("bar","Bar only",{primaryFunction:"Bar",functions:["Bar"]}),person("busy","Busy")];
const state={people,scheduleAssignments:[{id:"busy-shift",date:"2026-10-22",personId:"busy",person:"Busy",function:"Front Desk",position:"Existing shift",start:"08:00",end:"12:00",location:"Apapacho",status:"DRAFT"}]} as ToolsState;
const reasonFor=(person:RosterPerson)=>responsibilityEligibility(state,operatingResponsibilities[0],"2026-10-22","07:00","14:00",person);
const onChange=vi.fn();let view:ReactTestRenderer;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
async function render(patch:Partial<React.ComponentProps<typeof SchedulePersonSelect>>={}){await act(async()=>{view=create(<SchedulePersonSelect people={people} value="" label="Choose person" ariaLabel="FD Staff AM person" disabled={false} reasonFor={reasonFor} onChange={onChange} {...patch}/>)});}
beforeEach(()=>{vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);onChange.mockReset();});
afterEach(async()=>{if(view)await act(async()=>view.unmount());vi.unstubAllGlobals();});
it("shows only active eligible people in alphabetical order, including unclassified staff",async()=>{
 await render({showStaffType:true});
 expect(view.root.findAllByType("option").map(node=>node.props.value)).toEqual(["","a","bar","z"]);
 expect(text(view.root)).toContain("Alpha · type not classified");
 const exclusions=view.root.findByProps({"aria-label":"FD Staff AM person exclusions"});
 expect(text(exclusions)).toContain("Former · Inactive");expect(text(exclusions)).not.toContain("Bar only");expect(text(exclusions)).toContain("overlaps");expect(onChange).not.toHaveBeenCalled();
});
it("retains a currently assigned inactive person without making them newly assignable",async()=>{
 await render({value:"former",currentName:"Saved former name"});
 const select=view.root.findByType("select"),saved=view.root.findAllByType("option").find(node=>node.props.value==="former")!;
 expect(select.props.value).toBe("former");expect(saved.props.disabled).toBe(true);expect(text(saved)).toContain("Saved former name · current assignment · Inactive");
 await act(async()=>select.props.onChange({target:{value:"former"}}));expect(onChange).not.toHaveBeenCalled();
 await act(async()=>select.props.onChange({target:{value:"a"}}));expect(onChange).toHaveBeenCalledWith("a");
});
it("retains an assigned person whose canonical record is unavailable without clearing the ID",async()=>{
 await render({value:"missing",currentName:"Historical saved name"});
 expect(view.root.findByType("select").props.value).toBe("missing");expect(text(view.root)).toContain("Historical saved name · current assignment · Person record unavailable");expect(onChange).not.toHaveBeenCalled();
});
it("reports no eligible people and keeps the explanatory exclusion route",async()=>{
 await render({people:people.filter(person=>["former","busy"].includes(person.id))});
 expect(view.root.findAllByType("option").map(node=>node.props.value)).toEqual([""]);
 expect(text(view.root.findByProps({role:"status"}))).toBe("No eligible people for these times.");expect(view.root.findAllByType("summary")).toHaveLength(1);
});
it("does not submit a disabled or excluded selection",async()=>{
 await render({disabled:true});const select=view.root.findByType("select");expect(select.props.disabled).toBe(true);
 await act(async()=>select.props.onChange({target:{value:"a"}}));await act(async()=>select.props.onChange({target:{value:"bar"}}));expect(onChange).not.toHaveBeenCalled();
});

it('limits Housekeeping choices, retains the saved name and makes eligible Night cover an explicit choice',async()=>{
 const rows=[...people,person('hk','Cleaner',{primaryFunction:'Cleaning',functions:['Cleaning']}),
  person('hk2','Second',{functions:['Front Desk','Cleaning']}),person('cover','Cover',{primaryFunction:'Night',functions:['Night']}),
  person('inactive','Inactive',{active:false,primaryFunction:'Cleaning',functions:['Cleaning']})];
 await render({housekeeping:true,people:rows,value:'bar',reasonFor:row=>row.id==='hk2'?'overlaps':null});
 const choices=()=>view.root.findAllByType('option').filter(o=>!o.props.disabled).map(o=>o.props.value);
 expect(choices()).toEqual(['hk']);
 expect(text(view.root)).toContain('Bar only · current assignment');
 expect(text(view.root)).not.toContain('Zeta');
 await act(async()=>view.root.findByType('input').props.onChange({target:{checked:true}}));
 expect(choices()).toEqual(['hk','cover']);
 expect(onChange).not.toHaveBeenCalled();
});
