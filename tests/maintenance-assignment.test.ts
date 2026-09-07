import {describe,expect,it} from "vitest";
import {assignMaintenanceTicket,maintenanceCanSubmit,validateMaintenanceAssignment} from "../src/domain/maintenance-assignment";
import type {MaintenanceTicket,RosterPerson} from "../src/domain/tools";

const person:RosterPerson={id:"person-1",name:"Alex",primaryFunction:"Maintenance",functions:["Maintenance"],phone:"",active:true};
const ticket:MaintenanceTicket={id:"MT-1",title:"Wi-Fi instability",area:"House",problemClass:"Wi-Fi issue",severity:"URGENT",owner:"Maintenance",status:"DIAGNOSING",reportedAt:"Now",due:"Same day",detail:"Service drops during evening peak",evidence:[]};

describe("maintenance assignment",()=>{
  it("requires an active named person",()=>{
    expect(validateMaintenanceAssignment([person],{personId:"",requiredOutcome:"Stable Wi-Fi",due:"Today 18:00"}).ok).toBe(false);
    expect(validateMaintenanceAssignment([{...person,active:false}],{personId:person.id,requiredOutcome:"Stable Wi-Fi",due:"Today 18:00"}).ok).toBe(false);
  });

  it("requires outcome and due commitment",()=>{
    expect(validateMaintenanceAssignment([person],{personId:person.id,requiredOutcome:"",due:"Today 18:00"}).ok).toBe(false);
    expect(validateMaintenanceAssignment([person],{personId:person.id,requiredOutcome:"Stable Wi-Fi",due:""}).ok).toBe(false);
  });

  it("records named accountability separately from the functional owner",()=>{
    const assigned=assignMaintenanceTicket(ticket,person,{personId:person.id,requiredOutcome:"Stable Wi-Fi in all guest areas",due:"2026-09-02T18:00"},"2026-09-02T04:00:00.000Z");
    expect(assigned.status).toBe("ASSIGNED");
    expect(assigned.owner).toBe("Maintenance");
    expect(assigned.assignedPersonId).toBe(person.id);
    expect(assigned.assignedPersonName).toBe("Alex");
    expect(assigned.requiredOutcome).toBe("Stable Wi-Fi in all guest areas");
    expect(assigned.assignmentDue).toBe("2026-09-03T00:00:00.000Z");
    expect(maintenanceCanSubmit(assigned)).toBe(true);
  });

  it("will not treat an unassigned ticket as ready to submit",()=>{
    expect(maintenanceCanSubmit({...ticket,status:"ASSIGNED"})).toBe(false);
  });
});
