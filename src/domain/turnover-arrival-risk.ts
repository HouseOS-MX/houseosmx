import type {OperatingMode} from "@/domain/operating-mode";

export type TurnoverArrivalRisk="READY"|"NORMAL"|"ATTENTION"|"AT_RISK"|"CRITICAL"|"OVERDUE"|"NO_DEADLINE";
export type TurnoverArrivalInterventionLevel="NONE"|"STAFF"|"MANAGER"|"GM";
export type TurnoverArrivalAssessment={
  risk:TurnoverArrivalRisk;
  minutesToArrival:number|null;
  intervention:{level:TurnoverArrivalInterventionLevel;required:boolean;reason:string};
  enforcement:"OBSERVATIONAL"|"ENFORCED";
};

/**
 * Approved House OS turnover timing policy (Decision 2 + Decision 3).
 * More than 3h: NORMAL. 3h: ATTENTION. 90m: AT RISK. 30m: CRITICAL.
 * A missed arrival deadline remains CRITICAL in management terms but is recorded
 * separately as OVERDUE so House OS never hides that time was already lost.
 */
export function turnoverArrivalRisk(minutesToArrival:number|null,verified=false):TurnoverArrivalRisk{
  if(verified)return"READY";
  if(minutesToArrival===null||!Number.isFinite(minutesToArrival))return"NO_DEADLINE";
  if(minutesToArrival<=0)return"OVERDUE";
  if(minutesToArrival<=30)return"CRITICAL";
  if(minutesToArrival<=90)return"AT_RISK";
  if(minutesToArrival<=180)return"ATTENTION";
  return"NORMAL";
}

export function turnoverArrivalAssessment(minutesToArrival:number|null,verified=false,mode:OperatingMode="LIVE"):TurnoverArrivalAssessment{
  const risk=turnoverArrivalRisk(minutesToArrival,verified);
  const enforcement=mode==="LIVE"?"ENFORCED":"OBSERVATIONAL";
  const observational=(level:TurnoverArrivalInterventionLevel,reason:string):TurnoverArrivalAssessment=>({risk,minutesToArrival,intervention:{level:mode==="LIVE"?level:"NONE",required:mode==="LIVE"&&level!=="NONE"&&level!=="STAFF",reason:mode==="LIVE"?reason:`${mode} mode · ${reason} · escalation is observational only`},enforcement});
  if(risk==="READY")return observational("NONE","Turnover is VERIFIED READY");
  if(risk==="NO_DEADLINE")return observational("NONE","Arrival deadline unavailable · House OS cannot manufacture a timing threshold");
  if(risk==="NORMAL")return observational("STAFF","More than 3 hours remain · assigned staff owns normal execution");
  if(risk==="ATTENTION")return observational("STAFF","3 hours or less remain · assigned staff attention required; no management intervention yet");
  if(risk==="AT_RISK")return observational("MANAGER","90 minutes or less remain and turnover is not VERIFIED READY · department/shift lead intervention required");
  return observational("GM",risk==="OVERDUE"?"Arrival deadline has passed and turnover is not VERIFIED READY · GM intervention required":"30 minutes or less remain and turnover is not VERIFIED READY · GM intervention required");
}
