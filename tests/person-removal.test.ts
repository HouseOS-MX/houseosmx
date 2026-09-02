import {describe,expect,it} from "vitest";
import {personRemovalMode} from "@/domain/person-removal";
import type {RosterPerson,ToolsState} from "@/domain/tools";

const person:RosterPerson={id:"person-a",name:"A",primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",active:true};
const state=():ToolsState=>({scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:[person],calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});

describe("canonical People removal",()=>{
 it("allows permanent directory deletion when no operational history exists",()=>{expect(personRemovalMode(state(),person.id)).toBe("DELETE")});
 it("forces deactivation when a shift references the Person ID",()=>{const current=state();current.scheduleAssignments.push({id:"shift-1",date:"2026-09-01",function:"Front Desk",position:"Front Desk",person:"A",personId:person.id,start:"07:00",end:"14:00",location:"Reception",status:"PUBLISHED"});expect(personRemovalMode(current,person.id)).toBe("DEACTIVATE")});
 it("forces deactivation when maintenance history references the person by name",()=>{const current=state();current.maintenanceTickets.push({id:"m1",title:"Repair",area:"Bar",problemClass:"Repair",severity:"NORMAL",owner:"A",status:"CLOSED",reportedAt:"2026-09-01",due:"2026-09-01",detail:"Done",evidence:[]});expect(personRemovalMode(current,person.id)).toBe("DEACTIVATE")});
});
