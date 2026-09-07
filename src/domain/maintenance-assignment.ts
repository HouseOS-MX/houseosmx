import {maintenanceCommitment} from "@/domain/maintenance-evidence";
import type {MaintenanceTicket,RosterPerson} from "@/domain/tools";

export type MaintenanceAssignmentInput={
  personId:string;
  requiredOutcome:string;
  due:string;
};

export function validateMaintenanceAssignment(people:RosterPerson[],input:MaintenanceAssignmentInput):{ok:true;person:RosterPerson}|{ok:false;error:string}{
  const person=people.find(row=>row.id===input.personId);
  if(!person)return{ok:false,error:"Choose a person from People."};
  if(!person.active)return{ok:false,error:"The selected person is inactive."};
  if(!input.requiredOutcome.trim())return{ok:false,error:"Required outcome is required before assignment."};
  if(!maintenanceCommitment(input.due))return{ok:false,error:"Choose a valid date and time for the commitment (Mexico City)."};
  return{ok:true,person};
}

export function assignMaintenanceTicket(ticket:MaintenanceTicket,person:RosterPerson,input:MaintenanceAssignmentInput,assignedAt:string):MaintenanceTicket{
  return{
    ...ticket,
    status:"ASSIGNED",
    assignedPersonId:person.id,
    assignedPersonName:person.name,
    requiredOutcome:input.requiredOutcome.trim(),
    assignmentDue:maintenanceCommitment(input.due),
    assignedAt,
  };
}

export function maintenanceCanSubmit(ticket:MaintenanceTicket):boolean{
  return ticket.status==="ASSIGNED"&&Boolean(ticket.assignedPersonId&&ticket.requiredOutcome?.trim()&&ticket.assignmentDue?.trim());
}
