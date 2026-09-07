import {HOUSE_TIME_ZONE} from "@/domain/operating-day";
import type {MaintenanceTicket} from "@/domain/tools";

export function maintenanceCommitment(value:string|undefined):string|undefined{
 if(!value)return undefined;
 if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value))return Number.isFinite(Date.parse(value))?value:undefined;
 const match=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(value);if(!match)return undefined;
 const [,year,month,day,hour,minute]=match,local=Date.UTC(+year,+month-1,+day,+hour,+minute);
 const format=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:HOUSE_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date).map(part=>[part.type,part.value]));
 let stamp=local;
 for(let i=0;i<3;i++){const p=format(new Date(stamp));stamp+=local-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);}
 const result=new Date(stamp),p=format(result);
 return p.year===year&&p.month===month&&p.day===day&&p.hour===hour&&p.minute===minute?result.toISOString():undefined;
}
export function maintenanceInspectionError(note:string|undefined){
 const text=note?.trim()||"";
 if(text.length<12||/^(management verification recorded|verified|looks (good|safe)|done|ok)[.!\s]*$/i.test(text))return "Enter the specific inspection or functional test result, including what was checked.";
 return null;
}
export function maintenanceRequirementFacts(ticket:MaintenanceTicket){
 return{
  assignedPersonId:ticket.assignedPersonId,
  requiredOutcome:ticket.requiredOutcome?.trim()||`${ticket.title} is verified resolved`,
  deadline:maintenanceCommitment(ticket.assignmentDue),
  verification:(ticket.status==="VERIFIED"||ticket.status==="CLOSED")&&ticket.verifiedAt&&ticket.verifiedById?{result:"VERIFIED" as const,verifiedAt:ticket.verifiedAt,verifiedBy:ticket.verifiedByName||ticket.verifiedById,reason:ticket.verification}:undefined,
 };
}
