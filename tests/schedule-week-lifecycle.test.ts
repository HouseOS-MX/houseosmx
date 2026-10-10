import {afterEach,beforeEach,expect,it,vi} from "vitest";
import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {ToolsRuntimeProvider,useToolsRuntime} from "@/components/ToolsRuntime";
import type {ToolsState} from "@/domain/tools";

const mocks=vi.hoisted(()=>({commit:vi.fn()}));
const monday={id:"mon",date:"2026-09-21",function:"Front Desk",position:"Shift",person:"Cassius",personId:"person-cassius",start:"08:00",end:"12:00",location:"Desk",status:"PUBLISHED" as const};
const tuesday={...monday,id:"tue",date:"2026-09-22",start:"12:00",end:"16:00"};
const nextWeek={...monday,id:"next",date:"2026-09-28"};
const seedState={
 scheduleStatus:"PUBLISHED",scheduleAssignments:[monday,tuesday,nextWeek],schedulePublications:{"2026-09-21":{weekStart:"2026-09-21",status:"PUBLISHED" as const},"2026-09-28":{weekStart:"2026-09-28",status:"PUBLISHED" as const}},
 people:[{id:"person-cassius",name:"Cassius",active:true,functions:["Front Desk" as const],primaryFunction:"Front Desk" as const}],calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]
} satisfies ToolsState;

vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({user:{id:'synthetic-actor',displayName:'Synthetic',role:'Owner'},profile:{properties:['8335835769864192'],permissions:"ALL"}})}));
vi.mock("@/lib/use-shared-state",()=>({useSharedState:()=>({state:seedState,sync:{status:"SYNCED"},commit:mocks.commit})}));
let runtime:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer;
function Probe(){runtime=useToolsRuntime();return null;}
beforeEach(async()=>{mocks.commit.mockReset().mockResolvedValue({});vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);await act(async()=>{renderer=create(createElement(ToolsRuntimeProvider,null,createElement(Probe)))});});
afterEach(async()=>{await act(async()=>renderer.unmount());vi.unstubAllGlobals()});
const submitted=()=>{const updater=mocks.commit.mock.calls[0][0] as (state:ToolsState)=>ToolsState;return updater(seedState)};

it("reopens every assignment in a published week when one assignment changes",async()=>{
 await runtime.updateScheduleAssignment("mon",{location:"New desk"});
 expect(submitted().scheduleAssignments.map(row=>[row.id,row.status])).toEqual([["mon","DRAFT"],["tue","DRAFT"],["next","PUBLISHED"]]);
 expect(submitted().schedulePublications?.["2026-09-21"]?.status).toBe("DRAFT");
});

it("reopens the whole affected week when an assignment is added or removed",async()=>{
 const {id:_,...newAssignment}=monday;
 await runtime.addScheduleAssignment({...newAssignment,start:"16:00",end:"20:00"});
 expect(submitted().scheduleAssignments.filter(row=>row.date.startsWith("2026-09-2")&&row.date!=="2026-09-28").every(row=>row.status==="DRAFT")).toBe(true);
 mocks.commit.mockClear();
 await runtime.removeScheduleAssignment("mon");
 expect(submitted().scheduleAssignments.find(row=>row.id==="tue")?.status).toBe("DRAFT");
 expect(submitted().scheduleAssignments.find(row=>row.id==="next")?.status).toBe("PUBLISHED");
});
