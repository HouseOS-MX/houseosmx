import {describe,expect,it} from "vitest";
import {activityBriefFields,activityPlanningMeasures,EVENT_BRIEF_SECTION_ORDER,occurrenceMeasures,planBriefFields} from "@/domain/event-brief";
import {generateRecurringActivities,type RecurrenceClock} from "@/domain/activity-recurrence";
import type {ActivityRecurrenceSeries,ActivityStandardDefinition,EventPlan,StandardTemplateDefinition,ToolsState} from "@/domain/tools";

const measure={id:"attendance",name:"Attendance",unit:"guests",metric:"manual" as const,target:40,explanation:"",successThreshold:"At least 40",planningAssumptions:"Dry weather"};
const plan:EventPlan={id:"plan",eventId:"event",status:"DRAFT",intention:"Bring guests together",guestPromise:"A welcoming shared night",propertyExpression:"Hosted with Apapacho warmth",experienceStandards:["Every guest is introduced"],antiStandards:["A generic nightclub"],decisionRules:["Pause admission at safe capacity"],successMeasures:[measure],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:""};
const definition:ActivityStandardDefinition={activityKey:"brief",title:"Brief activity",start:"20:00",end:"22:00",location:"Rooftop",owner:"Activities",intention:plan.intention,guestPromise:plan.guestPromise,...activityBriefFields(plan),successMeasures:[measure],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:""};

describe("Event Builder brief structure",()=>{
  it("uses the exact six-section planning order",()=>expect(EVENT_BRIEF_SECTION_ORDER).toEqual(["Intention","What this event must not become","What makes this activity uniquely Apapacho","Decision Rules","Targets","Master Execution Plan"]));
  it("keeps property expression distinct from intention, promise and experience standards",()=>{expect(plan.propertyExpression).not.toBe(plan.intention);expect(plan.propertyExpression).not.toBe(plan.guestPromise);expect(plan.propertyExpression).not.toBe(plan.experienceStandards?.[0])});
  it("round-trips brief fields through an Activity Standard without losing canonical meaning",()=>expect(planBriefFields(definition)).toEqual(activityBriefFields(plan)));
  it("keeps Activity Standard targets planning-only while preserving occurrence results",()=>{const resultPlan={...plan,successMeasures:[{...measure,actual:35,explanation:"Rain"}]};const planning=activityPlanningMeasures(resultPlan)[0];expect(planning).toMatchObject({target:40,explanation:""});expect("actual" in planning).toBe(false);expect(occurrenceMeasures({...definition,successMeasures:activityPlanningMeasures(resultPlan)},resultPlan)[0]).toMatchObject({target:40,actual:35,explanation:"Rain"})});
  it("preserves intention, anti-standards, property expression, rules and planning-only targets through serialization",()=>{const saved=JSON.parse(JSON.stringify(plan)) as EventPlan;expect(saved).toMatchObject({intention:plan.intention,antiStandards:plan.antiStandards,propertyExpression:plan.propertyExpression,decisionRules:plan.decisionRules,successMeasures:[{target:40,planningAssumptions:"Dry weather"}]});expect(saved.successMeasures?.[0].actual).toBeUndefined()});
  it("keeps the pinned Activity Standard canonical for generated recurring occurrences",()=>{
    const standard:StandardTemplateDefinition={id:"std-brief-v1",title:"Brief Standard",area:"Activities",version:1,status:"PUBLISHED",owner:"Management",intent:definition.intention,criteria:[],evidence:"Event Command",verifier:"Management",frequency:"Weekly",failureResponse:"Pause",changeNote:"v1",activityDefinition:definition};
    const clock:RecurrenceClock={date:"2026-09-21",time:"10:00",iso:"2026-09-21T16:00:00.000Z"};
    const series:ActivityRecurrenceSeries={id:"rec-brief",activityKey:"brief",title:"Brief activity",frequency:"WEEKLY",weekday:5,startDate:"2026-09-25",active:true,skippedDates:[],activityStandardId:standard.id,activityStandardVersion:1,createdAt:clock.iso,createdBy:"Owner",updatedAt:clock.iso,updatedBy:"Owner"};
    const state:ToolsState={scheduleStatus:"DRAFT",scheduleAssignments:[],people:[],calendarEvents:[],activityRecurrenceSeries:[series],eventPlans:[],marketingItems:[],checklists:[],standards:[standard],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
    const first=generateRecurringActivities(state,series.id,clock).state.eventPlans[0];
    expect(first).toMatchObject({activityStandardId:standard.id,activityStandardVersion:1,intention:plan.intention,propertyExpression:plan.propertyExpression,antiStandards:plan.antiStandards,decisionRules:plan.decisionRules,successMeasures:[{target:40}]});
  });
});
