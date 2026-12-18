import {reportingDates} from "@/domain/reporting-period";
import {applyStayCharges,stayTotal,type StayCharges} from "./private-stay-rate";

export const ACCOMMODATION_SOURCE_BASIS="Cloudbeds Rooms Sold, ADR, RevPar and Occupancy (report 110) · Stay Date · exact room-type filters · Cloudbeds Occupancy, not Adjusted Occupancy · native adjustments and no-show treatment";
export type AccommodationScope={propertyId:string;startDate:string;endDate:string;currency:string};
export type AccommodationCategory="DORM"|"PRIVATE";
export type AccommodationFreshness="CURRENT"|"LAST_CONFIRMED"|"UNAVAILABLE";
export type FilteredAccommodationFacts={revenue:number|null;soldAccommodations:number|null;rate:number|null;occupancyPct:number|null;sourceCapacity:number|null};
export type AccommodationIssue={code:string;category:AccommodationCategory|null;message:string};
export type AccommodationPerformance=AccommodationScope&{
 schemaVersion:2;serviceState:"OPEN"|"CLOSED"|"MIXED"|"BOOKED";freshness:AccommodationFreshness;asOf:string|null;retrievedAt:string|null;
 sourceBasis:string;reportId:110;completeness:"COMPLETE"|"PARTIAL"|"UNAVAILABLE";
 dorm:{revenue:number|null;soldAccommodations:number|null;sourceCapacity:number|null;occupancyPct:number|null;abr:number|null};
 private:{revenue:number|null;roomsSold:number|null;sourceCapacity:number|null;occupancyPct:number|null;adr:number|null;stay?:StayCharges|null};
 coverage:{days:number;revenueComplete:boolean;dormComplete:boolean;privateComplete:boolean};
 reconciliation:{dormRateDelta:number|null;privateRateDelta:number|null;rateBasis:"CLOUDBEDS_FILTERED_RATE"|"WEIGHTED_SOURCE_FACTS";tolerance:number};
 issues:AccommodationIssue[];
};
export const roundAccommodation=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
// Raw report 110 records retain their native basis. Apapacho reads always set stay, including null for missing evidence.
export function privatePricingRevenue(model:AccommodationPerformance|null|undefined){
 const p=model?.private;
 return p?.stay===undefined?p?.revenue??null:p.stay?p.stay.cents/100:null;
}
export function netPrivateRevpar(model:AccommodationPerformance|null|undefined){
 const p=model?.private;
 if(!p||!finite(p.revenue)||!finite(p.sourceCapacity)||p.sourceCapacity<=0)return null;
 return Math.sign(p.revenue)*Math.round(Math.round(Math.abs(p.revenue)*100)/p.sourceCapacity)/100;
}
/** Read-only projection of the same filtered category facts used by every consumer. */
export function accommodationPerformanceValues(model:AccommodationPerformance|null|undefined){
 const availableRevenue=(revenue:number|null|undefined,capacity:number|null|undefined)=>finite(revenue)&&finite(capacity)&&capacity>0?roundAccommodation(revenue/capacity):null;
 return{
  dormAbr:model?.dorm.abr??null,
  dormRevPab:availableRevenue(model?.dorm.revenue,model?.dorm.sourceCapacity),
  dormOccupancy:model?.dorm.occupancyPct??null,
  privateAdr:model?.private.adr??null,
  privateRevpar:model?.private.stay===undefined?availableRevenue(model?.private.revenue,model?.private.sourceCapacity):
    model.private.stay&&finite(model.private.sourceCapacity)&&model.private.sourceCapacity>0?Math.round(model.private.stay.cents/model.private.sourceCapacity)/100:null,
  privateOccupancy:model?.private.occupancyPct??null,
 };
}
const total=(values:Array<number|null>)=>values.every(finite)?roundAccommodation(values.reduce<number>((sum,value)=>sum+(value??0),0)):null;
const empty=():FilteredAccommodationFacts=>({revenue:null,soldAccommodations:null,rate:null,occupancyPct:null,sourceCapacity:null});

export function unavailableAccommodation(scope:AccommodationScope,serviceState:AccommodationPerformance["serviceState"],message:string):AccommodationPerformance{
 return {schemaVersion:2,...scope,serviceState,freshness:"UNAVAILABLE",asOf:null,retrievedAt:null,sourceBasis:ACCOMMODATION_SOURCE_BASIS,reportId:110,completeness:"UNAVAILABLE",dorm:{revenue:null,soldAccommodations:null,sourceCapacity:null,occupancyPct:null,abr:null},private:{revenue:null,roomsSold:null,sourceCapacity:null,occupancyPct:null,adr:null},coverage:{days:reportingDates(scope.startDate,scope.endDate).length,revenueComplete:false,dormComplete:false,privateComplete:false},reconciliation:{dormRateDelta:null,privateRateDelta:null,rateBasis:"CLOUDBEDS_FILTERED_RATE",tolerance:0.01},issues:[{code:"SOURCE_UNAVAILABLE",category:null,message}]};
}

/** Cloudbeds owns the denominator and occupancy. No physical-unit or transaction joins. */
export function buildFilteredAccommodation(input:{scope:AccommodationScope;serviceState:AccommodationPerformance["serviceState"];asOf:string|null;retrievedAt:string|null;freshness?:AccommodationFreshness;dorm:FilteredAccommodationFacts|null;private:FilteredAccommodationFacts|null;issues?:AccommodationIssue[];rateBasis?:AccommodationPerformance["reconciliation"]["rateBasis"]}):AccommodationPerformance{
 const model=unavailableAccommodation(input.scope,input.serviceState,"");
 model.issues=[...(input.issues??[])];model.asOf=input.asOf;model.retrievedAt=input.retrievedAt;model.freshness=input.freshness??(input.asOf?"CURRENT":"LAST_CONFIRMED");
 model.reconciliation.rateBasis=input.rateBasis??"CLOUDBEDS_FILTERED_RATE";
 const normalize=(facts:FilteredAccommodationFacts|null,category:AccommodationCategory)=>{
  if(!facts){model.issues.push({code:"CATEGORY_SOURCE_UNAVAILABLE",category,message:`${category} filtered reporting is unavailable.`});return {...empty(),delta:null,complete:false};}
  const revenue=finite(facts.revenue)?facts.revenue:null,sold=finite(facts.soldAccommodations)&&Number.isInteger(facts.soldAccommodations)&&facts.soldAccommodations>=0?facts.soldAccommodations:null;
  const occupancyPct=finite(facts.occupancyPct)&&facts.occupancyPct>=0&&facts.occupancyPct<=100?facts.occupancyPct:null;
  const capacity=finite(facts.sourceCapacity)&&facts.sourceCapacity>=0?facts.sourceCapacity:null;
  const quotient=revenue!==null&&sold!==null&&sold>0?roundAccommodation(revenue/sold):null;
  let rate=finite(facts.rate)&&sold!==null&&sold>0?roundAccommodation(facts.rate):null;
  const delta=rate!==null&&quotient!==null?roundAccommodation(rate-quotient):null;
  if(delta!==null&&Math.abs(delta)>model.reconciliation.tolerance){rate=null;model.issues.push({code:"FILTERED_RATE_MISMATCH",category,message:"Cloudbeds rate differs from the same filtered revenue / sold-accommodation facts; the rate is withheld."});}
  if(input.rateBasis==="WEIGHTED_SOURCE_FACTS")rate=quotient;
  const complete=revenue!==null&&sold!==null&&occupancyPct!==null&&(sold===0||rate!==null);
  if(!complete)model.issues.push({code:"CATEGORY_SOURCE_PARTIAL",category,message:`${category} filtered report is missing a required fact; missing values remain unavailable.`});
  return {revenue,soldAccommodations:sold,rate,occupancyPct,sourceCapacity:capacity,delta,complete};
 };
 const dorm=normalize(input.dorm,"DORM"),privateFacts=normalize(input.private,"PRIVATE");
 model.dorm={revenue:dorm.revenue,soldAccommodations:dorm.soldAccommodations,sourceCapacity:dorm.sourceCapacity,occupancyPct:dorm.occupancyPct,abr:dorm.rate};
 model.private={revenue:privateFacts.revenue,roomsSold:privateFacts.soldAccommodations,sourceCapacity:privateFacts.sourceCapacity,occupancyPct:privateFacts.occupancyPct,adr:privateFacts.rate};
 model.reconciliation.dormRateDelta=dorm.delta;model.reconciliation.privateRateDelta=privateFacts.delta;
 model.coverage={...model.coverage,revenueComplete:dorm.revenue!==null&&privateFacts.revenue!==null,dormComplete:dorm.complete,privateComplete:privateFacts.complete};
 const anyFact=[dorm,privateFacts].some(row=>[row.revenue,row.soldAccommodations,row.rate,row.occupancyPct].some(finite));
 model.completeness=dorm.complete&&privateFacts.complete&&input.asOf?"COMPLETE":anyFact?"PARTIAL":"UNAVAILABLE";
 if(!anyFact)model.freshness="UNAVAILABLE";
 if(!input.asOf&&anyFact)model.issues.push({code:"SOURCE_FRESHNESS_UNCONFIRMED",category:null,message:"Cloudbeds dataset freshness is unavailable; retrieval time is not represented as source freshness."});
 return model;
}

/** Complete daily filtered-fact fallback. Never average rates or reconstruct physical inventory. */
export function aggregateAccommodationPeriod(facts:AccommodationPerformance[],startDate:string,endDate:string):AccommodationPerformance{
 if(!facts.length)throw new Error("Accommodation period needs daily source facts.");
 const first=facts[0],scope={propertyId:first.propertyId,startDate,endDate,currency:first.currency},dates=reportingDates(startDate,endDate);
 const inScope=facts.length===dates.length&&new Set(facts.map(row=>row.startDate)).size===dates.length&&facts.every(row=>row.propertyId===scope.propertyId&&row.currency===scope.currency&&row.startDate===row.endDate&&dates.includes(row.startDate));
 if(!inScope)return unavailableAccommodation(scope,"CLOSED","Daily category scope is incomplete or inconsistent.");
 if(facts.length===1)return applyStayCharges(first,first.private.stay??null);
 const category=(kind:"dorm"|"private"):FilteredAccommodationFacts=>{
  if(facts.some(row=>row.issues.some(issue=>issue.code==="FILTERED_RATE_MISMATCH"&&issue.category===(kind==="dorm"?"DORM":"PRIVATE"))))return empty();
  const rows=facts.map(row=>row[kind]),revenue=total(rows.map(row=>row.revenue)),sold=total(facts.map(row=>kind==="dorm"?row.dorm.soldAccommodations:row.private.roomsSold)),capacity=total(rows.map(row=>row.sourceCapacity));
  return {revenue,soldAccommodations:sold,rate:null,sourceCapacity:capacity,occupancyPct:rows.every(row=>row.occupancyPct!==null)&&sold!==null&&capacity!==null&&capacity>0?roundAccommodation(sold/capacity*100):null};
 };
 const oldest=(values:Array<string|null>)=>values.every(value=>value&&Number.isFinite(Date.parse(value)))?(values as string[]).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null;
 const model=buildFilteredAccommodation({scope,serviceState:facts.every(row=>row.serviceState==="CLOSED")?"CLOSED":"MIXED",asOf:oldest(facts.map(row=>row.asOf)),retrievedAt:oldest(facts.map(row=>row.retrievedAt)),freshness:facts.every(row=>row.freshness==="CURRENT")?"CURRENT":"LAST_CONFIRMED",dorm:category("dorm"),private:category("private"),rateBasis:"WEIGHTED_SOURCE_FACTS",issues:facts.flatMap(row=>row.issues)});
 return applyStayCharges(model,stayTotal(facts.map(f=>f.private.stay)));
}
