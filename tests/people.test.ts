import {describe,expect,it} from "vitest";
import {personRemovalMode,repairPeopleCodes} from "@/domain/people";
import type {RosterPerson,ToolsState} from "@/domain/tools";

const basePerson=(id:string,name:string,userCode?:string)=>({id,name,userCode,primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",active:true}) as Omit<RosterPerson,"userCode">&{userCode?:string};
const state=(people:RosterPerson[]):ToolsState=>({scheduleStatus:"DRAFT",scheduleAssignments:[],people,nextPersonCode:10,calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});

describe("People codes",()=>{
  it("repairs duplicate legacy codes into a sequential unique series",()=>{
    const repaired=repairPeopleCodes([basePerson("a","A","04"),basePerson("b","B","04"),basePerson("c","C","04")]);
    expect(repaired.people.map(person=>person.userCode)).toEqual(["01","02","03"]);
    expect(repaired.nextCode).toBe(4);
    expect(repaired.repaired).toBe(true);
  });

  it("keeps valid unique codes and advances after the highest code",()=>{
    const repaired=repairPeopleCodes([basePerson("a","A","04"),basePerson("b","B","05")]);
    expect(repaired.people.map(person=>person.userCode)).toEqual(["04","05"]);
    expect(repaired.nextCode).toBe(6);
    expect(repaired.repaired).toBe(false);
  });
});

describe("People deletion",()=>{
  it("allows permanent deletion when no operational history exists",()=>{
    const people=repairPeopleCodes([basePerson("a","A","01")]).people;
    expect(personRemovalMode(state(people),"a")).toBe("DELETE");
  });

  it("forces deactivation when a schedule assignment references the person",()=>{
    const people=repairPeopleCodes([basePerson("a","A","01")]).people;
    const withHistory=state(people);
    withHistory.scheduleAssignments.push({id:"s1",date:"2026-09-01",function:"Front Desk",position:"Front Desk",person:"A",personId:"a",start:"07:00",end:"14:00",location:"Reception",status:"PUBLISHED"});
    expect(personRemovalMode(withHistory,"a")).toBe("DEACTIVATE");
  });
});
