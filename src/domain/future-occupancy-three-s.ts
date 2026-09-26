import {createHash} from "node:crypto";

export const FUTURE_OCCUPANCY_THRESHOLD_PCT=75;
export type FutureOccupancySourceState="CURRENT"|"LAST CONFIRMED"|"INCOMPLETE"|"UNAVAILABLE";
export type FutureOccupancySignalState="ABOVE_THRESHOLD"|"BELOW_THRESHOLD"|"INCOMPLETE";
export type FutureOccupancyAuditResult="COMPLIANT"|"NON_COMPLIANT"|"INCOMPLETE"|"NOT_YET_ENFORCEABLE";
export type FutureOccupancyRequirementProjection="CREATE_OR_UPDATE"|"RESOLVE_RECOVERED"|"CANCEL_STARTED_BELOW_TARGET"|"CANCEL_STARTED_INCOMPLETE"|"NONE";

export interface FutureOccupancyInput{
  operatingDate:string;subjectDate:string;bookedPhysicalUnits:number|null;livePhysicalUnits:number|null;
  configuredCapacity:number|null;sourceState:FutureOccupancySourceState;sourceTimestamp:string;calculatedAt?:string;
}
export interface FutureOccupancyEvaluation extends FutureOccupancyInput{
  source:"CLOUDBEDS";daysUntil:number;lifecycle:"NOT_YET_ENFORCEABLE"|"ENFORCEABLE"|"STARTED";
  sourceComplete:boolean;occupancyPct:number|null;thresholdPct:75;differencePercentagePoints:number|null;
  signalState:FutureOccupancySignalState;auditResult:FutureOccupancyAuditResult;
  requirementProjection:FutureOccupancyRequirementProjection;priority:"NORMAL"|"HIGH"|null;
  deadline:string;fingerprint:string;calculatedAt:string;
}

const dateDays=(value:string)=>Date.parse(`${value}T00:00:00Z`)/86_400_000;
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const deadline=(date:string)=>new Date(`${date}T07:00:00-06:00`).toISOString();

export function evaluateFutureOccupancy(input:FutureOccupancyInput):FutureOccupancyEvaluation{
  const calculatedAt=input.calculatedAt||new Date().toISOString();
  const daysUntil=Math.round(dateDays(input.subjectDate)-dateDays(input.operatingDate));
  const lifecycle:FutureOccupancyEvaluation["lifecycle"]=daysUntil<=0?"STARTED":daysUntil<=3?"ENFORCEABLE":"NOT_YET_ENFORCEABLE";
  const sourceComplete=input.sourceState==="CURRENT"&&input.bookedPhysicalUnits!==null&&input.livePhysicalUnits!==null&&input.livePhysicalUnits>0;
  const occupancyPct=sourceComplete?round(input.bookedPhysicalUnits!/input.livePhysicalUnits!*100):null;
  const differencePercentagePoints=occupancyPct===null?null:round(occupancyPct-FUTURE_OCCUPANCY_THRESHOLD_PCT);
  const signalState:FutureOccupancySignalState=!sourceComplete?"INCOMPLETE":occupancyPct!>=FUTURE_OCCUPANCY_THRESHOLD_PCT?"ABOVE_THRESHOLD":"BELOW_THRESHOLD";
  const auditResult:FutureOccupancyAuditResult=lifecycle==="NOT_YET_ENFORCEABLE"?"NOT_YET_ENFORCEABLE":signalState==="INCOMPLETE"?"INCOMPLETE":signalState==="ABOVE_THRESHOLD"?"COMPLIANT":"NON_COMPLIANT";
  const requirementProjection:FutureOccupancyRequirementProjection=lifecycle==="NOT_YET_ENFORCEABLE"?"NONE":lifecycle==="STARTED"?(signalState==="ABOVE_THRESHOLD"?"RESOLVE_RECOVERED":signalState==="BELOW_THRESHOLD"?"CANCEL_STARTED_BELOW_TARGET":"CANCEL_STARTED_INCOMPLETE"):signalState==="BELOW_THRESHOLD"?"CREATE_OR_UPDATE":signalState==="ABOVE_THRESHOLD"?"RESOLVE_RECOVERED":"NONE";
  const priority:FutureOccupancyEvaluation["priority"]=lifecycle==="ENFORCEABLE"&&signalState==="BELOW_THRESHOLD"?(daysUntil===1?"HIGH":"NORMAL"):null;
  const core={...input,source:"CLOUDBEDS" as const,daysUntil,lifecycle,sourceComplete,occupancyPct,thresholdPct:FUTURE_OCCUPANCY_THRESHOLD_PCT as 75,differencePercentagePoints,signalState,auditResult,requirementProjection,priority,deadline:deadline(input.subjectDate),calculatedAt};
  const fingerprint=createHash("sha256").update(JSON.stringify({subjectDate:core.subjectDate,bookedPhysicalUnits:core.bookedPhysicalUnits,livePhysicalUnits:core.livePhysicalUnits,configuredCapacity:core.configuredCapacity,sourceState:core.sourceState,sourceComplete:core.sourceComplete,occupancyPct:core.occupancyPct,signalState:core.signalState,auditResult:core.auditResult,requirementProjection:core.requirementProjection,priority:core.priority})).digest("hex");
  return{...core,fingerprint};
}
