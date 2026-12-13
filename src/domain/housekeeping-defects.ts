import type {MaintenanceSeverity,MaintenanceStatus,MaintenanceTicket} from "@/domain/tools";

export type TurnoverDefectImpact="BLOCKING"|"NON_BLOCKING";
export type TurnoverDefectClass="SAFETY"|"SECURITY"|"SANITATION"|"ELECTRICAL"|"SIGNIFICANT_LEAK"|"ESSENTIAL_FUNCTION"|"OTHER_BLOCKING"|"COSMETIC"|"OTHER_NON_BLOCKING";

const blockingClasses=new Set<TurnoverDefectClass>(["SAFETY","SECURITY","SANITATION","ELECTRICAL","SIGNIFICANT_LEAK","ESSENTIAL_FUNCTION","OTHER_BLOCKING"]);
const terminalMaintenanceStatuses=new Set<MaintenanceStatus>(["VERIFIED","CLOSED"]);

export function defectImpactForClass(problemClass:TurnoverDefectClass):TurnoverDefectImpact{return blockingClasses.has(problemClass)?"BLOCKING":"NON_BLOCKING";}
export function defectSeverity(impact:TurnoverDefectImpact):MaintenanceSeverity{return impact==="BLOCKING"?"CRITICAL":"NORMAL";}
export function activeBlockingTurnoverDefects(tickets:MaintenanceTicket[],workId:string){
 const prior=/^turnover-\d{4}-\d{2}-\d{2}-(.+)_prior$/.exec(workId)?.[1];
 return tickets.filter(ticket=>(ticket.sourceWorkId===workId||prior&&ticket.sourceWorkId?.match(/^turnover-\d{4}-\d{2}-\d{2}-(.+?)(?:_prior)?$/)?.[1]===prior)&&ticket.defectImpact==="BLOCKING"&&!terminalMaintenanceStatuses.has(ticket.status));}
export function validateTurnoverDefect(input:{impact:TurnoverDefectImpact;problemClass:TurnoverDefectClass;detail:string}){
 const expected=defectImpactForClass(input.problemClass);
 if(input.impact!==expected)throw new Error(`${input.problemClass.replaceAll("_"," ")} must be classified ${expected.replaceAll("_"," ")}.`);
 if(input.detail.trim().length<4)throw new Error("Defect detail is required.");
 return{impact:input.impact,problemClass:input.problemClass,detail:input.detail.trim(),severity:defectSeverity(input.impact)};
}
