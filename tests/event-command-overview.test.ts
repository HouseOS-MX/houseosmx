import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {EventBriefContext} from "@/components/EventBriefContext";
import {generateRecurringActivities,type RecurrenceClock} from "@/domain/activity-recurrence";
import {rolePermissions} from "@/config/access/permissions";
import type {ActivityRecurrenceSeries,ActivityStandardDefinition,EventPlan,StandardTemplateDefinition,ToolsState} from "@/domain/tools";

const plan:EventPlan={id:"plan",eventId:"event",status:"PUBLISHED",intention:"Create belonging",guestPromise:"A welcoming shared night",propertyExpression:"Hosted with Apapacho warmth",antiStandards:["A generic nightclub"],decisionRules:["Pause admission at safe capacity"],successMeasures:[{id:"attendance",name:"Attendance",unit:"guests",metric:"manual",target:40,actual:35,explanation:"Rain reduced walk-ins",successThreshold:"At least 40",planningAssumptions:"Dry weather"}],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[{id:"host",department:"Activities",task:"Host the night",status:"OPEN"}],performance:{participants:35,notes:"Result notes"},debrief:{worked:"Team coordination",improve:"Promotion",surprised:"Rain",nextChange:"Start earlier",improvementOwner:"Activities",standardRevision:"No"},notes:""};
const html=(value:EventPlan)=>renderToStaticMarkup(createElement(EventBriefContext,{plan:value}));

describe("Event Command Event Overview",()=>{
  it("shows the canonical Intention",()=>expect(html(plan)).toContain("Create belonging"));
  it("shows what the event must not become",()=>expect(html(plan)).toContain("A generic nightclub"));
  it("shows the property expression",()=>expect(html(plan)).toContain("Hosted with Apapacho warmth"));
  it("shows Decision Rules",()=>expect(html(plan)).toContain("Pause admission at safe capacity"));
  it("shows approved target value, unit, threshold and assumptions",()=>{const value=html(plan);for(const text of ["Attendance","40","guests","At least 40","Dry weather"])expect(value).toContain(text)});
  it("keeps Guest Promise visibly separate from Intention",()=>{const value=html(plan);expect(value).toContain("Guest promise");expect(value.indexOf("A welcoming shared night")).not.toBe(value.indexOf("Create belonging"))});
  it("does not duplicate actuals, explanations, result notes or debrief",()=>{const value=html(plan);for(const text of ["35","Rain reduced walk-ins","Result notes","Team coordination"])expect(value).not.toContain(text)});
  it("is read-only and does not duplicate the Master Execution Plan",()=>{const value=html(plan);expect(value).not.toMatch(/<(input|textarea|select|button)\b/);expect(value).not.toContain("Host the night");expect(value).not.toContain("Master execution plan")});
  it("renders a legacy Event without propertyExpression truthfully",()=>expect(html({...plan,propertyExpression:undefined})).toContain("Not recorded for this event."));
  it("survives canonical serialization without changing its context",()=>{const restored=JSON.parse(JSON.stringify(plan)) as EventPlan;expect(html(restored)).toBe(html(plan))});
  it("remains visible to Owner, GM and Reception under current Event Command policy",()=>{for(const role of ["Owner","General Manager","Reception"] as const)expect(rolePermissions[role]).toContain("EVENTS_VIEW");expect(rolePermissions.Reception).not.toContain("EVENT_EDIT")});
  it("uses the occurrence plan pinned to its Standard version even when a newer Standard exists",()=>{
    const definition=(version:number):ActivityStandardDefinition=>({activityKey:"weekly-night",title:"Weekly night",start:"20:00",end:"22:00",location:"Rooftop",owner:"Activities",intention:`Pinned intention v${version}`,guestPromise:`Pinned promise v${version}`,propertyExpression:`Pinned expression v${version}`,antiStandards:[`Anti v${version}`],decisionRules:[`Rule v${version}`],successMeasures:[{id:"attendance",name:"Attendance",unit:"guests",target:version===1?40:60,metric:"manual"}],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:""});
    const standard=(id:string,version:number):StandardTemplateDefinition=>({id,title:"Weekly Standard",area:"Activities",version,status:"PUBLISHED",owner:"Management",intent:`v${version}`,criteria:[],evidence:"Event Command",verifier:"Management",frequency:"Weekly",failureResponse:"Pause",changeNote:`v${version}`,activityDefinition:definition(version)});
    const v1=standard("std-v1",1),v2=standard("std-v2",2),clock:RecurrenceClock={date:"2026-09-21",time:"10:00",iso:"2026-09-21T16:00:00.000Z"};
    const series:ActivityRecurrenceSeries={id:"series",activityKey:"weekly-night",title:"Weekly night",frequency:"WEEKLY",weekday:5,startDate:"2026-09-25",active:true,skippedDates:[],activityStandardId:v1.id,activityStandardVersion:1,createdAt:clock.iso,createdBy:"Owner",updatedAt:clock.iso,updatedBy:"Owner"};
    const state:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],people:[],calendarEvents:[],activityRecurrenceSeries:[series],eventPlans:[],marketingItems:[],checklists:[],standards:[v2,v1],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
    const occurrence=generateRecurringActivities(state,series.id,clock).state.eventPlans[0],value=html(occurrence);
    expect(occurrence).toMatchObject({activityStandardId:v1.id,activityStandardVersion:1});expect(value).toContain("Pinned intention v1");expect(value).toContain("40");expect(value).not.toContain("Pinned intention v2");expect(value).not.toContain("60");
  });
});

