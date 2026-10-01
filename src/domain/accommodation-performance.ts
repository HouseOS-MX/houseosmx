import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {reportingDates} from "@/domain/reporting-period";

export const ACCOMMODATION_REVENUE_BASIS="Cloudbeds service-date room revenue · posted room rates, other room revenue and adjustments · excluding taxes, fees and cancellation fees";
export const ACCOMMODATION_ROUNDING_TOLERANCE=0.01;
export type AccommodationCategory="DORM"|"PRIVATE"|"UNMAPPED"|"EXCLUDED";
export type AccommodationFreshness="CURRENT"|"LAST_CONFIRMED"|"UNAVAILABLE";
export type AccommodationReference={propertyId:string;date:string;currency:string;roomRevenue:number|null;asOf:string|null;freshness:AccommodationFreshness};
export type AccommodationAssignment={propertyId:string;date:string;reservationId:string;subReservationId:string|null;unitId:string;unitName:string};
export type AccommodationRevenueLine={id:string;propertyId:string;date:string;currency:string;amount:number;reservationId:string|null;subReservationId:string|null};
export type AccommodationInventoryNight={propertyId:string;date:string;unitId:string;unitName:string;sellable:boolean};
export type AccommodationIssue={code:string;population:string[];message:string};
export type AccommodationPerformance={
 schemaVersion:1;propertyId:string;startDate:string;endDate:string;currency:string;
 serviceState:"OPEN"|"CLOSED"|"MIXED"|"BOOKED";freshness:AccommodationFreshness;asOf:string|null;
 sourceBasis:string;completeness:"COMPLETE"|"PARTIAL"|"UNAVAILABLE";
 dorm:{revenue:number|null;soldBedNights:number|null;availableBedNights:number|null;occupancyPct:number|null;abr:number|null};
 private:{revenue:number|null;soldRoomNights:number|null;availableRoomNights:number|null;occupancyPct:number|null;adr:number|null};
 coverage:{revenueComplete:boolean;attributionComplete:boolean;soldComplete:boolean;inventoryComplete:boolean;days:number;unmappedTransactions:number;unmappedSoldNights:number};
 reconciliation:{cloudbedsRoomRevenue:number|null;classifiedRevenue:number|null;unmappedRevenue:number|null;postedRoomRevenue:number|null;delta:number|null;unclassifiedDifference:number|null;tolerance:number;referenceAsOf:string|null};
 issues:AccommodationIssue[];
};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const finite=(value:number|null):value is number=>value!==null&&Number.isFinite(value);
const sum=(values:Array<number|null>)=>values.every(finite)?round(values.reduce<number>((total,value)=>total+(value??0),0)):null;
const oldest=(values:Array<string|null>)=>values.every(value=>value!==null&&Number.isFinite(Date.parse(value)))?[...values as string[]].sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null;
const key=(...values:string[])=>JSON.stringify(values);
const roomKinds=new Map(apapacho.rooms.map(room=>[room.id,room.kind]));

/** Reuses the physical Apapacho map. A dorm room without an exact bed is not a bed-night. */
export function classifyAccommodationUnit(unitId:string,unitName:string){
 if(!unitId.trim())return{category:"UNMAPPED" as AccommodationCategory,physicalKey:null};
 const mapping=mapCloudbedsUnit(unitId,unitName),roomId=mapping.houseRoomId;
 if(!roomId)return{category:"UNMAPPED" as AccommodationCategory,physicalKey:null};
 // The canonical property map identifies room 11 as volunteer accommodation.
 if(roomId==="room-11")return{category:"EXCLUDED" as AccommodationCategory,physicalKey:null};
 const kind=roomKinds.get(roomId);
 if(kind==="PRIVATE")return{category:"PRIVATE" as AccommodationCategory,physicalKey:roomId};
 if(kind==="DORM"&&mapping.bedNumber!==null&&mapping.bedNumber>0)return{category:"DORM" as AccommodationCategory,physicalKey:key(roomId,String(mapping.bedNumber))};
 return{category:"UNMAPPED" as AccommodationCategory,physicalKey:null};
}

function derive(model:AccommodationPerformance):AccommodationPerformance{
 const r=model.reconciliation,c=model.coverage;
 r.classifiedRevenue=sum([model.dorm.revenue,model.private.revenue]);
 r.delta=finite(r.cloudbedsRoomRevenue)&&finite(r.postedRoomRevenue)?round(r.cloudbedsRoomRevenue-r.postedRoomRevenue):null;
 r.unclassifiedDifference=finite(r.cloudbedsRoomRevenue)&&finite(r.classifiedRevenue)?round(r.cloudbedsRoomRevenue-r.classifiedRevenue):null;
 c.revenueComplete=c.attributionComplete&&r.delta!==null&&Math.abs(r.delta)<=r.tolerance&&r.unmappedRevenue===0&&model.freshness!=="UNAVAILABLE"&&model.asOf!==null;
 model.dorm.abr=c.revenueComplete&&c.soldComplete&&finite(model.dorm.revenue)&&finite(model.dorm.soldBedNights)&&model.dorm.soldBedNights>0?round(model.dorm.revenue/model.dorm.soldBedNights):null;
 model.private.adr=c.revenueComplete&&c.soldComplete&&finite(model.private.revenue)&&finite(model.private.soldRoomNights)&&model.private.soldRoomNights>0?round(model.private.revenue/model.private.soldRoomNights):null;
 const occupancy=(sold:number|null,available:number|null)=>c.soldComplete&&c.inventoryComplete&&finite(sold)&&finite(available)&&available>0&&sold<=available?round(sold/available*100):null;
 model.dorm.occupancyPct=occupancy(model.dorm.soldBedNights,model.dorm.availableBedNights);
 model.private.occupancyPct=occupancy(model.private.soldRoomNights,model.private.availableRoomNights);
 model.completeness=c.revenueComplete&&c.soldComplete&&c.inventoryComplete?"COMPLETE":finite(r.cloudbedsRoomRevenue)||finite(r.postedRoomRevenue)||c.soldComplete?"PARTIAL":"UNAVAILABLE";
 return model;
}

export function unavailableAccommodation(reference:AccommodationReference,serviceState:AccommodationPerformance["serviceState"],message:string):AccommodationPerformance{
 return derive({schemaVersion:1,propertyId:reference.propertyId,startDate:reference.date,endDate:reference.date,currency:reference.currency,serviceState,freshness:reference.freshness,asOf:reference.asOf,sourceBasis:ACCOMMODATION_REVENUE_BASIS,completeness:"UNAVAILABLE",dorm:{revenue:null,soldBedNights:null,availableBedNights:null,occupancyPct:null,abr:null},private:{revenue:null,soldRoomNights:null,availableRoomNights:null,occupancyPct:null,adr:null},coverage:{revenueComplete:false,attributionComplete:false,soldComplete:false,inventoryComplete:false,days:1,unmappedTransactions:0,unmappedSoldNights:0},reconciliation:{cloudbedsRoomRevenue:reference.roomRevenue,classifiedRevenue:null,unmappedRevenue:null,postedRoomRevenue:null,delta:null,unclassifiedDifference:reference.roomRevenue,tolerance:ACCOMMODATION_ROUNDING_TOLERANCE,referenceAsOf:reference.asOf},issues:[{code:"SOURCE_INCOMPLETE",population:[],message}]});
}

export function buildAccommodationDay(input:{reference:AccommodationReference;serviceState:"OPEN"|"CLOSED";asOf:string;assignments:AccommodationAssignment[];assignmentsComplete:boolean;unassignedUnits:number;revenueLines:AccommodationRevenueLine[];revenueComplete:boolean;inventory:AccommodationInventoryNight[]|null;inventoryComplete:boolean;issues?:AccommodationIssue[]}):AccommodationPerformance{
 const {reference}=input,model=unavailableAccommodation(reference,input.serviceState,""),issues:AccommodationIssue[]=[...(input.issues??[])];
 model.asOf=oldest([input.asOf,reference.asOf]);
 const inScope=(row:{propertyId:string;date:string})=>row.propertyId===reference.propertyId&&row.date===reference.date;
 let soldComplete=input.assignmentsComplete&&input.unassignedUnits===0,attributionComplete=input.revenueComplete,unknownSold=input.unassignedUnits;
 const assigned=new Map<string,Map<string,ReturnType<typeof classifyAccommodationUnit>>>();
 for(const row of input.assignments){
  if(!inScope(row)||!row.reservationId){soldComplete=false;issues.push({code:"ASSIGNMENT_SCOPE_MISMATCH",population:[row.reservationId],message:"Assignment identity, property or service date differs from the selected facts."});continue;}
  const mapped=classifyAccommodationUnit(row.unitId,row.unitName),bookingKey=key(row.reservationId,row.subReservationId??`unidentified:${row.unitId}`),units=assigned.get(bookingKey)??new Map();
  units.set(mapped.physicalKey??key("unknown",row.unitId),mapped);assigned.set(bookingKey,units);
 }
 const physical=new Map<string,AccommodationCategory>(),categoryByBooking=new Map<string,AccommodationCategory>();
 for(const [booking,units] of assigned){
  if(units.size!==1){soldComplete=false;unknownSold++;issues.push({code:"AMBIGUOUS_DATED_ASSIGNMENT",population:[booking],message:"More than one physical unit for a booking-room on this service date; a move cannot be assigned to a sold night deterministically."});continue;}
  const [unitKey,mapped]=[...units.entries()][0];categoryByBooking.set(booking,mapped.category);
  if(mapped.category==="EXCLUDED")continue;
  if(mapped.category==="UNMAPPED"){soldComplete=false;unknownSold++;issues.push({code:"UNMAPPED_SOLD_NIGHT",population:[booking],message:"An exact sellable physical bed or private room could not be mapped."});continue;}
  // Duplicate provider rows, extensions and splits cannot add another physical unit-night.
  physical.set(unitKey,mapped.category);
 }
 let dormRevenue=0,privateRevenue=0,unmappedRevenue=0,unknownTransactions=0;
 const byId=new Map<string,AccommodationRevenueLine>(),conflictingIds=new Set<string>();
 for(const row of input.revenueLines){
  if(!row.id||!inScope(row)||row.currency!==reference.currency||!Number.isFinite(row.amount)){attributionComplete=false;issues.push({code:"REVENUE_SCOPE_OR_AMOUNT_INVALID",population:row.id?[row.id]:[],message:"A revenue row has no exact identity, amount, currency, property or service date."});continue;}
  const previous=byId.get(row.id);
  if(previous&&JSON.stringify(previous)!==JSON.stringify(row)){conflictingIds.add(row.id);attributionComplete=false;}
  else byId.set(row.id,row);
 }
 for(const [id,row] of byId){
  if(conflictingIds.has(id)){issues.push({code:"CONFLICTING_TRANSACTION_ID",population:[id],message:"Conflicting versions of a provider transaction are withheld."});continue;}
  const category=row.reservationId&&row.subReservationId?categoryByBooking.get(key(row.reservationId,row.subReservationId)):null;
  if(category==="DORM")dormRevenue+=row.amount;
  else if(category==="PRIVATE")privateRevenue+=row.amount;
  else{unmappedRevenue+=row.amount;unknownTransactions++;attributionComplete=false;issues.push({code:"UNMAPPED_REVENUE",population:[id],message:"Posted revenue lacks an exact dated booking-room assignment to a sellable category."});}
 }
 model.dorm.revenue=input.revenueComplete?round(dormRevenue):byId.size?round(dormRevenue):null;
 model.private.revenue=input.revenueComplete?round(privateRevenue):byId.size?round(privateRevenue):null;
 model.dorm.soldBedNights=input.assignmentsComplete? [...physical.values()].filter(value=>value==="DORM").length:null;
 model.private.soldRoomNights=input.assignmentsComplete? [...physical.values()].filter(value=>value==="PRIVATE").length:null;
 model.reconciliation.unmappedRevenue=input.revenueComplete||byId.size?round(unmappedRevenue):null;
 model.reconciliation.postedRoomRevenue=sum([model.dorm.revenue,model.private.revenue,model.reconciliation.unmappedRevenue]);
 let inventoryComplete=input.inventoryComplete&&input.inventory!==null;
 if(input.inventory!==null){
  const available=new Map<string,AccommodationCategory>(),excluded=new Set<string>();
  for(const row of input.inventory){
   if(!inScope(row)){inventoryComplete=false;continue;}
   const mapped=classifyAccommodationUnit(row.unitId,row.unitName);
   if(mapped.category==="EXCLUDED")continue;
   if(!mapped.physicalKey){inventoryComplete=false;issues.push({code:"UNMAPPED_INVENTORY",population:[row.unitId],message:"A physical inventory unit could not be mapped to a bed or private room."});continue;}
   if(!row.sellable)excluded.add(mapped.physicalKey);
   else available.set(mapped.physicalKey,mapped.category);
  }
  for(const excludedKey of excluded)available.delete(excludedKey);
  model.dorm.availableBedNights=inventoryComplete?[...available.values()].filter(value=>value==="DORM").length:null;
  model.private.availableRoomNights=inventoryComplete?[...available.values()].filter(value=>value==="PRIVATE").length:null;
 }
 if(input.unassignedUnits)issues.push({code:"UNASSIGNED_SOLD_POPULATION",population:[],message:`${input.unassignedUnits} Cloudbeds units have no physical assignment; no category is guessed.`});
 if(!inventoryComplete)issues.push({code:"INVENTORY_INCOMPLETE",population:[],message:"Dated sellable inventory and blocks are not fully confirmed; availability and occupancy are withheld."});
 if(model.asOf===null)issues.push({code:"FRESHNESS_UNCONFIRMED",population:[],message:"Required source timestamps are missing or invalid; category rates are withheld."});
 model.coverage={revenueComplete:false,attributionComplete,soldComplete,inventoryComplete,days:1,unmappedTransactions:unknownTransactions,unmappedSoldNights:unknownSold};model.issues=issues;
 derive(model);
 if(model.reconciliation.delta!==null&&Math.abs(model.reconciliation.delta)>model.reconciliation.tolerance)model.issues.push({code:"RECONCILIATION_DIFFERENCE",population:[],message:"Posted category evidence does not reconcile to the Cloudbeds report total. The difference remains unexplained; rates are withheld."});
 return model;
}

/** Rechecks cached category evidence against the SAME financial total used by its caller. */
export function reconcileAccommodationReference(model:AccommodationPerformance,reference:AccommodationReference){
 if(model.propertyId!==reference.propertyId||model.startDate!==reference.date||model.endDate!==reference.date||model.currency!==reference.currency)return unavailableAccommodation(reference,model.serviceState,"Retained category evidence has a different property, service date or currency.");
 const next:AccommodationPerformance={...model,dorm:{...model.dorm},private:{...model.private},coverage:{...model.coverage},reconciliation:{...model.reconciliation,cloudbedsRoomRevenue:reference.roomRevenue,referenceAsOf:reference.asOf},issues:model.issues.filter(issue=>issue.code!=="RECONCILIATION_DIFFERENCE"),asOf:oldest([model.asOf,reference.asOf]),freshness:model.freshness==="UNAVAILABLE"||reference.freshness==="UNAVAILABLE"?"UNAVAILABLE":model.freshness==="LAST_CONFIRMED"||reference.freshness==="LAST_CONFIRMED"?"LAST_CONFIRMED":"CURRENT"};
 derive(next);
 if(next.reconciliation.delta!==null&&Math.abs(next.reconciliation.delta)>next.reconciliation.tolerance)next.issues.push({code:"RECONCILIATION_DIFFERENCE",population:[],message:"The retained category evidence differs from this financial report's Cloudbeds total; rates are withheld."});
 return next;
}

export function aggregateAccommodationPeriod(facts:AccommodationPerformance[],startDate:string,endDate:string):AccommodationPerformance{
 const dates=reportingDates(startDate,endDate),first=facts[0];if(!first)throw new Error("Accommodation aggregation requires a scoped daily fact.");
 const scopeValid=facts.every(f=>f.propertyId===first.propertyId&&f.currency===first.currency&&f.sourceBasis===first.sourceBasis&&f.startDate===f.endDate),dateSet=new Set(facts.map(f=>f.startDate));
 const datesComplete=scopeValid&&dateSet.size===facts.length&&facts.length===dates.length&&dates.every(date=>dateSet.has(date));
 const ordered=[...facts].sort((a,b)=>a.startDate.localeCompare(b.startDate)),total=(values:Array<number|null>)=>datesComplete?sum(values):null;
 const result:AccommodationPerformance={...first,startDate,endDate,asOf:oldest(facts.map(f=>f.asOf)),freshness:facts.some(f=>f.freshness==="UNAVAILABLE")?"UNAVAILABLE":facts.some(f=>f.freshness==="LAST_CONFIRMED")?"LAST_CONFIRMED":"CURRENT",serviceState:facts.every(f=>f.serviceState==="CLOSED")?"CLOSED":facts.every(f=>f.serviceState==="BOOKED")?"BOOKED":facts.length===1?first.serviceState:"MIXED",dorm:{revenue:total(facts.map(f=>f.dorm.revenue)),soldBedNights:total(facts.map(f=>f.dorm.soldBedNights)),availableBedNights:total(facts.map(f=>f.dorm.availableBedNights)),occupancyPct:null,abr:null},private:{revenue:total(facts.map(f=>f.private.revenue)),soldRoomNights:total(facts.map(f=>f.private.soldRoomNights)),availableRoomNights:total(facts.map(f=>f.private.availableRoomNights)),occupancyPct:null,adr:null},coverage:{days:dates.length,revenueComplete:false,attributionComplete:datesComplete&&facts.every(f=>f.coverage.revenueComplete),soldComplete:datesComplete&&facts.every(f=>f.coverage.soldComplete),inventoryComplete:datesComplete&&facts.every(f=>f.coverage.inventoryComplete),unmappedTransactions:facts.reduce((v,f)=>v+f.coverage.unmappedTransactions,0),unmappedSoldNights:facts.reduce((v,f)=>v+f.coverage.unmappedSoldNights,0)},reconciliation:{...first.reconciliation,cloudbedsRoomRevenue:total(facts.map(f=>f.reconciliation.cloudbedsRoomRevenue)),classifiedRevenue:null,unmappedRevenue:total(facts.map(f=>f.reconciliation.unmappedRevenue)),postedRoomRevenue:total(facts.map(f=>f.reconciliation.postedRoomRevenue)),delta:null,unclassifiedDifference:null,referenceAsOf:oldest(facts.map(f=>f.reconciliation.referenceAsOf))},issues:ordered.flatMap(f=>f.issues.map(issue=>({...issue,message:`${f.startDate}: ${issue.message}`})))};
 if(!datesComplete)result.issues.push({code:"PERIOD_SCOPE_INCOMPLETE",population:[],message:"Missing, duplicate or incompatible daily source facts; period values are withheld."});
 return derive(result);
}
