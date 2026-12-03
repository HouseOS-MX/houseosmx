import type {DiscountReview,OverviewRevenuePeriod,OverviewRevenueSection,WeeklyRevenuePerformance} from "@/domain/overview-financial-pulse";
import {isHousekeepingAlertPaused, type HousekeepingAlertSource} from './housekeeping-alerts';
import type {GuestCase} from "@/domain/types";

export type ManagementAlertSeverity="CRITICAL"|"HIGH_PRIORITY"|"AT_RISK"|"WATCH"|"INFO";
export type ManagementAlertSource="REQUIREMENT"|"GUEST_CONDUCT"|"BED_REVENUE"|"BAR_REVENUE"|"WEEKLY_REVENUE"|"BAR_DISCOUNT"|"HOSTELWORLD_REPUTATION";
export type ManagementAlert={
  id:string;
  source:ManagementAlertSource;
  severity:ManagementAlertSeverity;
  fact:string;
  impact:string;
  action:string;
  href:string;
  freshness:string;
  owner:string;
};
export type ManagementAlertCondition={id:string;source:ManagementAlertSource;label:string;reason:string;href:string;freshness:string};
export type ManagementAlertProjection={
  asOf:string;
  alerts:ManagementAlert[];
  conditions:ManagementAlertCondition[];
  policy:{persisted:boolean;acknowledgement:boolean;occupancyAlert:boolean};
};

type ReputationInput={propertyId:string;freshness:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";observedDate:string|null;rating:number|null;reviewCount:number|null};
type ControlInput=HousekeepingAlertSource&{requirementId:string;sourceRef?:string;priority:"CRITICAL"|"HIGH"|"NORMAL"|"LOW";observation:string;requiredOutcome:string;owner:string;status:string;operatingMode:string;management:{level:string;required:boolean;reason:string}};
type ProjectionInput={
  asOf:string;
  bed:OverviewRevenueSection;
  bar:OverviewRevenueSection;
  weekly:WeeklyRevenuePerformance;
  discountReview:DiscountReview|null;
  reputation:ReputationInput;
  controls:ControlInput[];
  guestConduct?:GuestCase[];
  visibility:{bed:boolean;bar:boolean;operational:boolean};
};

export type FinancialManagementAlertInput=Pick<ProjectionInput,"asOf"|"bed"|"bar"|"weekly"|"discountReview">&{visibility:Pick<ProjectionInput["visibility"],"bed"|"bar">};
export type SecondaryManagementAlertInput=Pick<ProjectionInput,"asOf"|"reputation"|"controls"|"guestConduct">&{visibility:Pick<ProjectionInput["visibility"],"operational">};

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const state=(value:string)=>value.replaceAll("_"," ");
const paceAlert=(source:"BED_REVENUE"|"BAR_REVENUE",period:OverviewRevenuePeriod|null):ManagementAlert|null=>{
  if(source==="BAR_REVENUE"&&period?.state!=="LIVE")return null;
  if(!period||!(["WATCH","AT_RISK"] as string[]).includes(period.pace.state))return null;
  const kind=source==="BED_REVENUE"?"Bed Revenue":"Bar Revenue",comparison=source==="BED_REVENUE"?"prior-year completed-service-day comparison":"approved intraday Parrot pace";
  return{id:`${source.toLowerCase()}:current`,source,severity:period.pace.state as "WATCH"|"AT_RISK",fact:`${kind} is ${state(period.pace.state)}${period.pace.percent===null?"":` at ${period.pace.percent}%`}.`,impact:`${period.amount===null?"The current value is unavailable.":`${money.format(period.amount)} is recorded`} against the ${comparison}.`,action:`Review the canonical ${kind} detail and its source coverage.`,href:source==="BED_REVENUE"?"/operations/cloudbeds/finance":"/operations/bar",freshness:`${state(period.state)} · ${period.coverage.label}`,owner:source==="BED_REVENUE"?"Financial reporting":"Bar responsibility"};
};
const paceCondition=(source:"BED_REVENUE"|"BAR_REVENUE",period:OverviewRevenuePeriod|null):ManagementAlertCondition|null=>period?.pace.state==="NOT_ESTABLISHED"?{id:`${source.toLowerCase()}:not-established`,source,label:`${source==="BED_REVENUE"?"Bed":"Bar"} Revenue pace not established`,reason:period.pace.label,href:source==="BED_REVENUE"?"/operations/cloudbeds/finance":"/operations/bar",freshness:`${state(period.state)} · ${period.coverage.label}`}:null;

const finish=(asOf:string,alerts:ManagementAlert[],conditions:ManagementAlertCondition[]):ManagementAlertProjection=>{
  const rank:Record<ManagementAlertSeverity,number>={CRITICAL:5,HIGH_PRIORITY:4,AT_RISK:3,WATCH:2,INFO:1};
  alerts.sort((a,b)=>rank[b.severity]-rank[a.severity]||a.id.localeCompare(b.id));
  return{asOf,alerts,conditions,policy:{persisted:false,acknowledgement:false,occupancyAlert:false}};
};

export const mergeManagementAlertProjections=(asOf:string,projections:Array<ManagementAlertProjection|null>):ManagementAlertProjection=>finish(asOf,projections.flatMap(row=>row?.alerts??[]),projections.flatMap(row=>row?.conditions??[]));

export function projectFinancialManagementAlerts(input:FinancialManagementAlertInput):ManagementAlertProjection{
  const alerts:ManagementAlert[]=[],conditions:ManagementAlertCondition[]=[];
  const bedMonth=input.bed.periods.find(period=>period.key==="MONTH")??null,barToday=input.bar.periods.find(period=>period.key==="TODAY")??null;
  if(input.visibility.bed){const alert=paceAlert("BED_REVENUE",bedMonth),condition=paceCondition("BED_REVENUE",bedMonth);if(alert)alerts.push(alert);if(condition)conditions.push(condition);}
  if(input.visibility.bar){const alert=paceAlert("BAR_REVENUE",barToday),condition=paceCondition("BAR_REVENUE",barToday);if(alert)alerts.push(alert);if(condition)conditions.push(condition);}
  if(input.visibility.bed&&input.visibility.bar){
    const weekly=input.weekly;
    if(weekly.state==="WATCH"||weekly.state==="AT_RISK")alerts.push({id:`weekly-revenue:${weekly.week.monday}`,source:"WEEKLY_REVENUE",severity:weekly.state,fact:`Weekly Revenue Performance is ${state(weekly.state)}.`,impact:weekly.reason,action:"Review the independent Bed and Bar completed-day comparisons.",href:"/operations/overview#weekly-revenue-performance",freshness:`${weekly.week.completedDays} completed service day${weekly.week.completedDays===1?"":"s"} · through ${weekly.week.completedThrough??"none"}`,owner:"Management"});
    if(weekly.state==="NOT_ESTABLISHED")conditions.push({id:`weekly-revenue:${weekly.week.monday}:not-established`,source:"WEEKLY_REVENUE",label:"Weekly Revenue Performance not established",reason:weekly.reason,href:"/operations/overview#weekly-revenue-performance",freshness:`${weekly.week.completedDays} completed service day${weekly.week.completedDays===1?"":"s"}`});
  }
  if(input.visibility.bar&&input.discountReview&&(input.discountReview.state==="ALERT"||input.discountReview.state==="LAST_KNOWN_ALERT"))alerts.push({id:input.discountReview.ruleKey,source:"BAR_DISCOUNT",severity:"WATCH",fact:`Bar discounts are ${input.discountReview.ratePct?.toFixed(2)??"—"}% of sales before discounts.`,impact:input.discountReview.reason,action:"Review the supporting finished-order Bar detail.",href:"/operations/bar",freshness:`${input.discountReview.sourceState}${input.discountReview.state==="LAST_KNOWN_ALERT"?" · last known":""} · ${input.discountReview.coverage}`,owner:"Bar responsibility"});
  return finish(input.asOf,alerts,conditions);
}

export function projectSecondaryManagementAlerts(input:SecondaryManagementAlertInput):ManagementAlertProjection{
  const alerts:ManagementAlert[]=[],conditions:ManagementAlertCondition[]=[];
  if(input.reputation.freshness==="AGING"||input.reputation.freshness==="STALE")alerts.push({id:`hostelworld-reputation:${input.reputation.propertyId}:freshness`,source:"HOSTELWORLD_REPUTATION",severity:input.reputation.freshness==="STALE"?"WATCH":"INFO",fact:`Hostelworld reputation evidence is ${input.reputation.freshness}.`,impact:input.reputation.rating===null?"No retained rating is available.":`${input.reputation.rating}/10 from ${input.reputation.reviewCount??"an unknown number of"} reviews was last observed ${input.reputation.observedDate??"on an unknown date"}.`,action:"Review the canonical reputation ledger and direct-source sync status.",href:"/operations/reputation",freshness:input.reputation.freshness,owner:"Management"});
  if(input.reputation.freshness==="UNAVAILABLE")conditions.push({id:`hostelworld-reputation:${input.reputation.propertyId}:unavailable`,source:"HOSTELWORLD_REPUTATION",label:"Hostelworld reputation unavailable",reason:"No canonical reputation observation is available; no rating is inferred.",href:"/operations/reputation",freshness:"UNAVAILABLE"});
  const guestConduct=input.guestConduct??[],conductIds=new Set(guestConduct.filter(row=>row.conduct&&row.category==="Guest Conduct & Safety"&&row.status!=="RESOLVED").map(row=>row.id));
  if(input.visibility.operational)for(const item of guestConduct){
    const conduct=item.conduct;if(!conduct||item.category!=="Guest Conduct & Safety"||item.status==="RESOLVED"||conduct.policyLevel===1)continue;
    const severity:ManagementAlertSeverity=conduct.policyLevel===4?"CRITICAL":conduct.policyLevel===3?"HIGH_PRIORITY":"WATCH";
    const level=conduct.policyLevel===null?"MANAGEMENT REVIEW REQUIRED":`LEVEL ${conduct.policyLevel}`;
    alerts.push({id:`guest-conduct:${item.id}`,source:"GUEST_CONDUCT",severity,fact:`Guest conduct · ${level} · ${conduct.offenseLabel}.`,impact:conduct.policyLevel===null?"The reported facts do not map to a listed offense. The incident remains unclassified until management reviews it.":`${item.guest} · ${item.location||"location not recorded"} · occurred ${conduct.occurredAt}.`,action:conduct.requiredActions.join(" "),href:"/operations/guest-care",freshness:`${conduct.classificationState.replaceAll("_"," ")} · ${conduct.outcome.replaceAll("_"," ")}`,owner:"Management"});
  }
  if(input.visibility.operational)for(const item of input.controls){
    if(isHousekeepingAlertPaused(item)||(item.sourceRef&&conductIds.has(item.sourceRef)))continue;
    if(item.priority!=="CRITICAL"&&!item.management.required)continue;
    const severity:ManagementAlertSeverity=item.priority==="CRITICAL"||["OWNER","GM"].includes(item.management.level)?"CRITICAL":"WATCH";
    alerts.push({id:`requirement:${item.requirementId}`,source:"REQUIREMENT",severity,fact:item.observation,impact:item.management.required?item.management.reason:`Current CRITICAL Requirement · ${item.status} · ${item.operatingMode} mode does not create staff-accountability enforcement.`,action:item.requiredOutcome,href:`/operations/requirements/${encodeURIComponent(item.requirementId)}`,freshness:`${item.status} · ${item.operatingMode}`,owner:item.owner});
  }
  return finish(input.asOf,alerts,conditions);
}

export function projectManagementAlerts(input:ProjectionInput):ManagementAlertProjection{
  const financial=projectFinancialManagementAlerts(input),secondary=projectSecondaryManagementAlerts(input);
  return mergeManagementAlertProjections(input.asOf,[financial,secondary]);
}
