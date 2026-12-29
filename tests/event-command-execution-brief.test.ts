import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {EventCommandReference} from "@/components/EventBriefContext";
import {EventCommandBrief} from "@/components/EventCommandBrief";
import type {EventPlan} from "@/domain/tools";

const plan:EventPlan={id:"plan",eventId:"event",status:"PUBLISHED",intention:"Create belonging",guestPromise:"A hosted night",antiStandards:["Generic nightclub"],decisionRules:["Pause at capacity"],successMeasures:[],dependencies:["Sound check complete"],contingencies:["Move inside if rain starts"],contentCapture:[],closeConditions:[],notes:"Protect the quiet-hours handover.",departmentWork:[{id:"welcome",department:"Activities",task:"Host the welcome",owner:"Event lead",workstream:"Guest arrival",workstreamOwner:"Operations",status:"OPEN",phase:"DURING",scheduledAt:"2026-09-21T20:00",dependencyIds:["sound"]},{id:"sound",department:"Operations",task:"Complete sound check",owner:"Technician",status:"DONE",phase:"BEFORE"}]};

describe("Event Command approved execution brief",()=>{
  const html=renderToStaticMarkup(createElement(EventCommandBrief,{plan}));
  it("shows the canonical Master Execution Plan with ownership and dependencies",()=>{for(const text of ["Master execution plan","Host the welcome","Event lead","Guest arrival","Operations","Complete sound check"])expect(html).toContain(text)});
  it("shows canonical plan-level dependencies, contingencies and execution notes",()=>{for(const text of ["Sound check complete","Move inside if rain starts","Protect the quiet-hours handover."])expect(html).toContain(text)});
  it("has no mutation controls and does not duplicate Day Sheet, results or debrief",()=>{expect(html).not.toMatch(/<(textarea|button)\b/);expect(html).not.toContain('type="text"');for(const text of ["Add departmental action","Remove action","Event Day Sheet","Event results","Results and Learning"])expect(html).not.toContain(text)});
  it("retains the reference details in Event Command without duplicating the working checklist",()=>{
    const reference=renderToStaticMarkup(createElement(EventCommandReference,{plan}));
    expect(reference).toBe(renderToStaticMarkup(createElement(EventCommandBrief,{plan,referenceOnly:true})));
    expect(reference).toContain("Sound check complete");
    expect(reference).toContain("Move inside if rain starts");
    expect(reference).toContain("Protect the quiet-hours handover.");
    expect(reference).not.toContain("Master execution plan");
    expect(reference).not.toContain("Host the welcome");
  });
  it("renders truthful missing context",()=>{const legacy={...plan,dependencies:[],contingencies:[],notes:"",departmentWork:[]};const value=renderToStaticMarkup(createElement(EventCommandBrief,{plan:legacy}));for(const text of ["No actions in this view","No plan-level dependencies recorded","No contingencies recorded","No execution notes recorded"])expect(value).toContain(text)});
});
