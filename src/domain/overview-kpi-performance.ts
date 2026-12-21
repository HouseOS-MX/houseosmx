import {barDailyGoal,BAR_GOALS_FROM} from "./bar-goals";
import type {OverviewFinancialPulse} from "@/domain/overview-financial-pulse";
import type {OverviewSourceResult} from "@/domain/overview-source-result";
import {privatePricingRevenue,accommodationPerformanceValues,type AccommodationPerformance} from "@/domain/accommodation-performance";

export const KPI_PROPERTY="8335835769864192";
export type KpiStatus="GREEN"|"YELLOW"|"RED"|"NEUTRAL";
export type KpiScope={propertyId:string;metric:string;department:string;segment:string;unit:string;date:string};
export type KpiEvidence={source:string;date:string|null;asOf:string|null;freshness:string;complete:boolean;phase:"OPEN"|"CLOSED"|"PROVISIONAL"};
export type KpiTarget={scope:Omit<KpiScope,"date">;value:number;direction:"HIGHER"|"LOWER";warningBoundary:number|null;source:string;effectiveFrom:string;effectiveThrough?:string;freshness:"CURRENT"|"STALE";phase:"INTRADAY"|"CLOSED"};
export type KpiDisplayBand={lower:number;upper:number;approvedOn:string;source:string};
export type KpiAssessment={scope:KpiScope;actual:number|null;target:KpiTarget|null;displayBand?:KpiDisplayBand;evidence:KpiEvidence;status:KpiStatus;label:string;reason:string;variance:number|null;variancePct:number|null;warningBasis:string|null};

/** Owner-approved display comparisons, not effective-dated financial budgets. */
export const ACCOMMODATION_DISPLAY_BANDS={
 "Occupancy":{lower:80,upper:90},
 "Dorm occupancy":{lower:80,upper:90},
 "Dorm ABR":{lower:250,upper:300},
 "Dorm RevPAB":{lower:250,upper:300},
 "Private occupancy":{lower:80,upper:90},
 "Private ADR":{lower:1100,upper:1500},
 "Private RevPAR":{lower:1200,upper:1400},
} as const satisfies Record<string,Pick<KpiDisplayBand,"lower"|"upper">>;
export type AccommodationKpiLabel=keyof typeof ACCOMMODATION_DISPLAY_BANDS;
export const ACCOMMODATION_BAND_APPROVAL={approvedOn:"2026-10-23",source:"Owner · C-KPI-THRESHOLDS-01"} as const;

const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T12:00:00Z"))&&new Date(v+"T12:00:00Z").toISOString().slice(0,10)===v;
export function kpiCalendarDate(value:Date|string){
 const date=value instanceof Date?value:new Date(value);
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(date):null;
}
const localTime=(value:Date|string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(value instanceof Date?value:new Date(value));
const round=(v:number)=>Math.round((v+Number.EPSILON)*100)/100;

export function neutralKpi(scope:KpiScope,actual:unknown,evidence:KpiEvidence,reason:string,target:KpiTarget|null=null):KpiAssessment{
 return{scope,actual:finite(actual)?actual:null,target,evidence,status:"NEUTRAL",label:"NOT ASSESSED",reason,variance:null,variancePct:null,warningBasis:null};
}

/** Read-only assessment. Missing authority/coverage never becomes a performance failure. */
export function assessKpi(input:{scope:KpiScope;actual:unknown;evidence:KpiEvidence;target:KpiTarget|null;missingTargetReason?:string}):KpiAssessment{
 const {scope,actual,evidence,target}=input;
 const neutral=(reason:string)=>neutralKpi(scope,actual,evidence,reason,target);
 if(!validDate(scope.date))return neutral("Source service date does not match this KPI.");
 if(!evidence.date)return neutral("Source evidence is unavailable; its service date is unconfirmed.");
 if(evidence.date!==scope.date)return neutral("Source service date does not match this KPI.");
 if(!finite(actual))return neutral("Actual value unavailable.");
 if(!["CURRENT","LIVE","COMPLETE"].includes(evidence.freshness)||!evidence.complete||!evidence.asOf||!Number.isFinite(Date.parse(evidence.asOf))||evidence.phase==="PROVISIONAL")return neutral("Current, complete evidence not established.");
 if(!target)return neutral(input.missingTargetReason||"No approved target for this service date.");
 if(target.freshness!=="CURRENT"||!target.source.trim()||!validDate(target.effectiveFrom)||(target.effectiveThrough!==undefined&&!validDate(target.effectiveThrough))||scope.date<target.effectiveFrom||(target.effectiveThrough!==undefined&&scope.date>target.effectiveThrough))return neutral("Target authority is stale or not effective for this date.");
 if((Object.keys(target.scope) as Array<keyof typeof target.scope>).some(key=>target.scope[key]!==scope[key]))return neutral("Target property, metric, segment or basis does not match.");
 if(!finite(target.value)||!(["HIGHER","LOWER"] as string[]).includes(target.direction)||target.warningBoundary!==null&&(!finite(target.warningBoundary)||(target.direction==="HIGHER"?target.warningBoundary>target.value:target.warningBoundary<target.value)))return neutral("Approved target or warning boundary is invalid.");
 if(target.phase==="CLOSED"&&evidence.phase!=="CLOSED")return neutral("Full-day target requires completed service-day evidence.");
 const met=target.direction==="HIGHER"?actual>=target.value:actual<=target.value;
 const warning=!met&&target.warningBoundary!==null&&(target.direction==="HIGHER"?actual>=target.warningBoundary:actual<=target.warningBoundary);
 const variance=actual-target.value;
 return{scope,actual,target,evidence,status:met?"GREEN":warning?"YELLOW":"RED",label:met?"ON TARGET":warning?"AT RISK":target.direction==="HIGHER"?"BELOW TARGET":"ABOVE LIMIT",reason:met?"Approved target met.":warning?"Within the approved warning band.":"Outside the approved acceptable range.",variance:round(variance),variancePct:target.value===0?null:round(variance/Math.abs(target.value)*100),warningBasis:target.warningBoundary===null?"Strict target; no warning tolerance approved.":`Approved warning boundary: ${target.warningBoundary}`};
}

const definitions:Record<string,{metric:string;department:string;segment:string;unit:string;reason:string}>={
 "Occupancy":{metric:"overallOccupancy",department:"Rooms",segment:"PROPERTY",unit:"percent",reason:"No approved, dated property occupancy target."},
 "Guests in house":{metric:"guestsInHouse",department:"Front Desk",segment:"CHECKED_IN_GUESTS",unit:"guests",reason:"Guest count is context; no approved performance rule."},
 "Arrivals today":{metric:"arrivals",department:"Front Desk",segment:"ARRIVING_GUESTS",unit:"guests",reason:"Arrival count alone is not a performance score."},
 "Departures today":{metric:"departures",department:"Front Desk",segment:"DEPARTING_GUESTS",unit:"guests",reason:"Departure count alone is not a performance score."},
 "Dorm occupancy":{metric:"dormOccupancy",department:"Rooms",segment:"DORM",unit:"percent",reason:"No approved, dated Dorm occupancy target."},
 "Dorm ABR":{metric:"dormAbr",department:"Rooms",segment:"DORM",unit:"MXN/sold bed",reason:"No approved, dated Dorm ABR target."},
 "Dorm RevPAB":{metric:"dormRevPab",department:"Rooms",segment:"DORM",unit:"MXN/available bed",reason:"No approved, dated Dorm RevPAB target."},
 "Private occupancy":{metric:"privateOccupancy",department:"Rooms",segment:"PRIVATE",unit:"percent",reason:"No approved, dated Private occupancy target."},
 "Private ADR":{metric:"privateAdr",department:"Rooms",segment:"PRIVATE",unit:"MXN/sold room",reason:"No approved, dated Private ADR target."},
 "Private RevPAR":{metric:"privateRevpar",department:"Rooms",segment:"PRIVATE",unit:"MXN/available room",reason:"No approved, dated Private RevPAR target."},
 "Money collected":{metric:"moneyCollected",department:"Money",segment:"ACCOUNTING_COLLECTIONS",unit:"MXN",reason:"No compatible approved collections target."},
 "Expected revenue":{metric:"expectedRoomRevenue",department:"Rooms",segment:"FORECAST_ROOM_REVENUE",unit:"MXN",reason:"No approved, dated room-revenue forecast budget."},
 "Revenue":{metric:"closedCloudbedsRevenue",department:"Money",segment:"CLOUDBEDS_TOTAL_REVENUE",unit:"MXN",reason:"No approved, dated budget for this revenue basis."},
};
export function assessUntargetedOverviewMetric(label:string,date:string,actual:unknown,evidence:KpiEvidence):KpiAssessment{
 const definition=definitions[label];
 if(!definition)throw new Error(`Unknown Overview KPI: ${label}`);
 const {reason,...identity}=definition;
 return assessKpi({scope:{propertyId:KPI_PROPERTY,date,...identity},actual,evidence,target:null,missingTargetReason:reason});
}

/** Current display policy may compare a completed date without backdating its approval. */
export function assessAccommodationKpi(label:AccommodationKpiLabel,date:string,actual:unknown,evidence:KpiEvidence,period:"TODAY"|"YESTERDAY",now=new Date()):KpiAssessment{
 const {reason:_,...identity}=definitions[label],scope={propertyId:KPI_PROPERTY,date,...identity};
 const displayBand={...ACCOMMODATION_DISPLAY_BANDS[label],...ACCOMMODATION_BAND_APPROVAL};
 const neutral=(reason:string):KpiAssessment=>({...neutralKpi(scope,actual,evidence,reason),displayBand});
 const today=kpiCalendarDate(now),captured=evidence.asOf?kpiCalendarDate(evidence.asOf):null;
 const yesterday=today?new Date(Date.parse(today+"T12:00:00Z")-86400000).toISOString().slice(0,10):null;
 if(!validDate(date)||evidence.date!==date||date!==(period==="TODAY"?today:yesterday))return neutral("Source service date does not match this Today/Yesterday KPI.");
 if(!finite(actual)||actual<0||identity.unit==="percent"&&actual>100)return neutral("Actual value unavailable or invalid.");
 if(!["CURRENT","LIVE","COMPLETE"].includes(evidence.freshness)||!evidence.complete||!captured)return neutral("Current, complete evidence not established.");
 if(Date.parse(evidence.asOf!)>now.getTime())return neutral("Source timestamp is in the future.");
 if(period==="TODAY"?(captured!==today||!["OPEN","PROVISIONAL"].includes(evidence.phase)):(evidence.phase!=="CLOSED"||captured<=date||captured>today!))return neutral("Source timing or open/closed service-day evidence is incompatible.");
 const status:KpiStatus=actual>displayBand.upper?"GREEN":actual>=displayBand.lower?"YELLOW":"RED";
 return{scope,actual,target:null,displayBand,evidence,status,label:status==="GREEN"?"ABOVE BAND":status==="YELLOW"?"WITHIN BAND":"BELOW BAND",reason:`Current Owner-approved display comparison${period==="TODAY"?"; open-day result remains provisional":"; approval is not backdated to the service date"}.`,variance:null,variancePct:null,warningBasis:`Yellow includes both ${displayBand.lower} and ${displayBand.upper}; green is strictly above ${displayBand.upper}.`};
}

/** Reuse the canonical filtered category scope; no provider request or displayed-value change. */
export function assessOverviewAccommodationKpis(model:AccommodationPerformance|undefined,date:string,sourceState:string,period:"TODAY"|"YESTERDAY",now=new Date()){
 const value=model?.startDate===date&&model.endDate===date?model:null,values=accommodationPerformanceValues(value);
 const evidence:KpiEvidence={source:"Cloudbeds filtered Report 110",date:value?.startDate??null,asOf:value?.asOf??null,freshness:sourceState==="CURRENT"?value?.freshness??"UNAVAILABLE":"LAST_CONFIRMED",complete:Boolean(value?.schemaVersion===2&&value.propertyId===KPI_PROPERTY&&value.reportId===110&&value.currency==="MXN"&&value.completeness==="COMPLETE"&&value.coverage.days===1&&value.coverage.revenueComplete&&value.coverage.dormComplete&&value.coverage.privateComplete&&value.issues.length===0&&(value.serviceState==="OPEN"||value.serviceState==="CLOSED")),phase:value?.serviceState==="CLOSED"?"CLOSED":"PROVISIONAL"};
 // Same canonical revenue/capacity basis as the display projection, before its two-decimal display rounding.
 const unroundedYield=(revenue:number|null|undefined,capacity:number|null|undefined)=>finite(revenue)&&finite(capacity)&&capacity>0?revenue/capacity:null;
 const actuals:Partial<Record<AccommodationKpiLabel,number|null>>={"Dorm occupancy":values.dormOccupancy,"Dorm ABR":values.dormAbr,"Dorm RevPAB":unroundedYield(value?.dorm.revenue,value?.dorm.sourceCapacity),"Private occupancy":values.privateOccupancy,"Private ADR":values.privateAdr,"Private RevPAR":unroundedYield(privatePricingRevenue(value),value?.private.sourceCapacity)};
 return Object.fromEntries(Object.entries(actuals).map(([label,actual])=>[label,assessAccommodationKpi(label as AccommodationKpiLabel,date,actual,evidence,period,now)]));
}

type BarSnapshot={date:string;asOf:string;freshness:string;summary:{revenue:number};coverage?:{truncated:boolean}};
const barScope=(date:string):KpiScope=>({propertyId:KPI_PROPERTY,metric:"barNetSales",department:"Bar",segment:"FINISHED_ORDER_NET_SALES",unit:"MXN",date});
const barTarget=(date:string):KpiTarget=>({scope:((({date:_,...scope})=>scope)(barScope(date))),value:barDailyGoal(date),direction:"HIGHER",warningBoundary:null,source:"Apapacho Bar Revenue Pace Standard v1",effectiveFrom:date>=BAR_GOALS_FROM?BAR_GOALS_FROM:"2026-09-25",freshness:"CURRENT",phase:"CLOSED"});

export function assessClosedBarKpi(snapshot:BarSnapshot|null,date:string,sourceState:string,now=new Date()):KpiAssessment{
 const scope=barScope(date),captured=snapshot?kpiCalendarDate(snapshot.asOf):null,today=kpiCalendarDate(now);
 const evidence:KpiEvidence={source:"Parrot closed-day finished-order net sales",date:snapshot?.date??null,asOf:snapshot?.asOf??null,freshness:sourceState==="CURRENT"&&snapshot?.freshness==="LIVE"?"COMPLETE":"UNAVAILABLE",complete:snapshot?.coverage?.truncated===false&&Boolean(today&&captured&&date<today&&captured>date),phase:"CLOSED"};
 if(!snapshot)return neutralKpi(scope,null,evidence,"Saved closed-day Bar sales are not available yet.",barTarget(date));
 return assessKpi({scope,actual:snapshot.summary.revenue,evidence,target:barTarget(date)});
}

/** Reuse the existing approved pace assessment only when it describes this exact displayed amount/date. */
export function assessLiveBarKpi(snapshot:BarSnapshot|null,date:string,sourceState:string,paceSource:OverviewSourceResult<OverviewFinancialPulse>|undefined,now=new Date()):KpiAssessment{
 const scope=barScope(date),evidence:KpiEvidence={source:"Parrot current-day finished-order net sales",date:snapshot?.date??null,asOf:snapshot?.asOf??null,freshness:sourceState==="CURRENT"&&snapshot?.freshness==="LIVE"?"LIVE":"UNAVAILABLE",complete:snapshot?.coverage?.truncated===false,phase:"OPEN"};
 const base=assessKpi({scope,actual:snapshot?.summary.revenue,evidence,target:null});
 if(base.reason!=="No approved target for this service date.")return base;
 const neutral=(reason:string)=>neutralKpi(scope,snapshot?.summary.revenue,evidence,reason);
 if(kpiCalendarDate(now)!==date)return neutral("Current Bar service date not confirmed.");
 if(localTime(now)<"20:00"||localTime(snapshot!.asOf)<"20:00")return neutral("Live pace assessment starts at the approved 20:00 checkpoint.");
 const pulse=paceSource?.value,period=pulse?.bar.periods.find(row=>row.key==="TODAY");
 if(paceSource?.state!=="CURRENT"||pulse?.property.id!==KPI_PROPERTY||kpiCalendarDate(pulse.asOf)!==date||localTime(pulse.asOf)<"20:00"||!pulse.bar.available||!period||period.state!=="LIVE"||period.currency!=="MXN"||period.amount!==snapshot!.summary.revenue||period.coverage.required!==1||period.coverage.available!==1)return neutral("Matching current daily pace evidence not confirmed.");
 const pace=period.pace;
 if(!["ON_PACE","WATCH","AT_RISK"].includes(pace.state)||!finite(pace.expected)||pace.expected<=0||!finite(pace.variance)||Math.round(pace.variance*100)!==Math.round((snapshot!.summary.revenue-pace.expected)*100)||(pace.state==="ON_PACE")!==(snapshot!.summary.revenue>=pace.expected))return neutral("Approved intraday pace model not established.");
 const target:KpiTarget={...barTarget(date),value:pace.expected,phase:"INTRADAY"};
 if(date<target.effectiveFrom)return neutral("Target is not effective for this date.");
 const status:KpiStatus=pace.state==="ON_PACE"?"GREEN":pace.state==="WATCH"?"YELLOW":"RED";
 return{scope,actual:snapshot!.summary.revenue,target,evidence:{...evidence,source:`${evidence.source}; canonical pace as of ${pulse.asOf}`},status,label:status==="GREEN"?"ON PACE":status==="YELLOW"?"AT RISK":"BELOW PACE",reason:"Approved median / lower-quartile intraday pace; daily amount and service date match.",variance:round(pace.variance),variancePct:round(pace.variance/pace.expected*100),warningBasis:"Existing canonical median / lower-quartile curve; numeric lower quartile is not exposed by this projection."};
}
