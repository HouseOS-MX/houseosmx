import {buildAccommodationDay,reconcileAccommodationReference,unavailableAccommodation,type AccommodationAssignment,type AccommodationInventoryNight,type AccommodationIssue,type AccommodationPerformance,type AccommodationReference,type AccommodationRevenueLine} from "@/domain/accommodation-performance";
import {getCanonicalData,readCanonicalData,readCanonicalDataMany,type CanonicalResult} from "@/server/canonical-data";
import {cloudbedsFetch} from "@/server/cloudbeds-request";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import type {CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import type {DailyFinancialFact} from "@/domain/financial";
import {getSharedDocumentRaw} from "@/server/house-store";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import type {GuestCase} from "@/domain/types";
import {validServiceDate} from "@/domain/reporting-period";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||"MXN").trim().toUpperCase();
const DOMAIN=(date:string)=>`accommodation-day-v1-${date}`;
const TTL=2*60_000;
export const MAX_ACCOMMODATION_LIVE_DAYS=7;
type Row=Record<string,unknown>;
const rec=(value:unknown):Row|null=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
// Provider IDs must remain strings; large numeric IDs cannot be rounded into new identities.
const id=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():typeof value==="number"&&Number.isSafeInteger(value)?String(value):null;
const number=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:typeof value==="string"&&value.trim()&&Number.isFinite(Number(value))?Number(value):null;
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const shift=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

export function normalizeDatedAssignments(payload:unknown,propertyId:string,date:string){
 const root=rec(payload);
 if(root?.success!==true||!Array.isArray(root.data))throw new Error("Cloudbeds dated assignments did not return a successful complete data array.");
 if(root.data.length>=5000)throw new Error("Cloudbeds dated assignment safety bound was reached.");
 const assignments:AccommodationAssignment[]=[];let unassignedUnits=0;
 for(const value of root.data){
  const row=rec(value),reservationId=id(row?.reservationID),unassigned=number(row?.unassigned);
  if(!reservationId||unassigned===null||!Number.isInteger(unassigned)||unassigned<0)throw new Error("Cloudbeds dated assignment population is incomplete.");
  unassignedUnits+=unassigned;
  if(row?.assigned===null||row?.assigned===undefined)continue;
  if(!Array.isArray(row.assigned))throw new Error("Cloudbeds dated assignment units are malformed.");
  for(const value of row.assigned){const unit=rec(value);assignments.push({propertyId,date,reservationId,subReservationId:id(unit?.subReservationID),unitId:id(unit?.roomID)??"",unitName:typeof unit?.roomName==="string"?unit.roomName:""});}
 }
 return{assignments,unassignedUnits};
}

/** Accounting examples express signed amounts in currency units. Scale describes precision, not a rescaling instruction. */
export function normalizePostedAccommodationTransactions(rows:unknown[],propertyId:string,date:string,currency:string){
 const revenueLines:AccommodationRevenueLine[]=[],issues:AccommodationIssue[]=[];let complete=true;
 for(const value of rows){
  const row=rec(value),code=id(row?.internalTransactionCode)?.toUpperCase();
  if(!code){complete=false;issues.push({code:"TRANSACTION_CODE_MISSING",population:[],message:"A transaction has no accounting code; accommodation scope cannot be established."});continue;}
  // Includes equal/opposite reversals, voids and room adjustments; payments/taxes are separate.
  if(!/^(1000|1100|1200)([ARV])?$/.test(code)){
   if(/^(1000|1100|1200)/.test(code)){complete=false;issues.push({code:"ROOM_TRANSACTION_CODE_UNKNOWN",population:[id(row?.id)??code],message:"An unknown room-family accounting code prevents complete revenue coverage."});}
   continue;
  }
  const amount=number(row?.amount),scale=number(row?.currencyScale),transactionId=id(row?.id);
  const invalidScale=row?.currencyScale!==undefined&&row?.currencyScale!==null&&(scale===null||!Number.isInteger(scale)||scale<0||scale>6);
  if(!transactionId||id(row?.propertyId)!==propertyId||row?.serviceDate!==date||row?.currency!==currency||amount===null||invalidScale){complete=false;issues.push({code:"TRANSACTION_SCOPE_OR_SCALE_INVALID",population:transactionId?[transactionId]:[],message:"A room-revenue transaction lacks exact property, service date, currency or amount, or declares an invalid decimal precision."});continue;}
  revenueLines.push({id:transactionId,propertyId,date,currency,amount,reservationId:row.sourceKind==="RESERVATION"?id(row.sourceIdentifier):null,subReservationId:row.sourceKind==="RESERVATION"?id(row.subSourceIdentifier):null});
 }
 return{revenueLines,issues,complete};
}

async function assignments(date:string){
 const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("Dated Cloudbeds physical assignments require the existing PMS credential.");
 const url=new URL("https://api.cloudbeds.com/api/v1.3/getReservationAssignments");url.searchParams.set("propertyID",PROPERTY_ID);url.searchParams.set("date",date);
 const response=await cloudbedsFetch(url,{cache:"no-store",signal:AbortSignal.timeout(12_000),headers:{accept:"application/json","x-api-key":key}});
 if(!response.ok)throw new Error(`Cloudbeds dated assignments failed (${response.status}).`);
 return normalizeDatedAssignments(await response.json(),PROPERTY_ID,date);
}

async function posted(date:string){
 const token=(process.env.CLOUDBEDS_ACCOUNTING_TOKEN||process.env.CLOUDBEDS_ACCESS_TOKEN||process.env.CLOUDBEDS_API_KEY||"").trim();if(!token)throw new Error("Posted accommodation evidence requires the existing Cloudbeds Accounting credential.");
 const signal=AbortSignal.timeout(15_000),rows:unknown[]=[],seen=new Set<string>();let pageToken:string|null=null;
 for(let page=0;page<3;page++){
  const response=await fetch("https://api.cloudbeds.com/accounting/v1.0/transactions",{method:"POST",cache:"no-store",signal,headers:{accept:"application/json","content-type":"application/json",Authorization:`Bearer ${token}`,"X-Property-ID":PROPERTY_ID},body:JSON.stringify({filters:{field:"service_date",operator:"equals",value:date},pageToken,limit:1100,sort:[{field:"transaction_datetime",direction:"asc"}]})});
  if(!response.ok)throw new Error(`Cloudbeds posted accommodation search failed (${response.status}).`);
  const root=rec(await response.json());if(!root||!Array.isArray(root.transactions))throw new Error("Cloudbeds posted transaction response is malformed; no empty/complete population is assumed.");
  rows.push(...root.transactions);const next=id(root.nextPageToken);
  if(!next)return normalizePostedAccommodationTransactions(rows,PROPERTY_ID,date,CURRENCY);
  if(!root.transactions.length||seen.has(next))throw new Error("Cloudbeds transaction pagination did not prove complete coverage.");
  seen.add(next);pageToken=next;
 }
 throw new Error("Cloudbeds accommodation transaction pagination exceeded the three-page read bound.");
}

async function currentInventory(date:string):Promise<{inventory:AccommodationInventoryNight[]|null;complete:boolean;asOf:string|null}>{
 if(date!==today())return{inventory:null,complete:false,asOf:null};
 const [result,house]=await Promise.all([readCanonicalData<CloudbedsTodaySnapshot>("pms-today",PROPERTY_ID),getSharedDocumentRaw("house")]);
 if(!result||result.data.property.id!==PROPERTY_ID||result.data.date!==date||!Number.isFinite(result.sync.ageMs)||result.sync.ageMs>TTL||!result.data.counts.housekeepingAvailable)return{inventory:null,complete:false,asOf:result?.data.asOf??null};
 const snapshot=result.data,houseState=rec(house?.state);
 if(houseState?.operatingDate!==date||!Array.isArray(houseState.guestCases))return{inventory:null,complete:false,asOf:snapshot.asOf};
 const localBlocks=openBedBlockUnitIds(houseState.guestCases as GuestCase[]),housekeeping=new Map(snapshot.housekeeping.map(unit=>[unit.roomID,unit]));
 const inventory=snapshot.rooms.filter(unit=>!unit.isVirtual).map(unit=>({propertyId:PROPERTY_ID,date,unitId:unit.roomID,unitName:unit.roomName,sellable:!housekeeping.get(unit.roomID)?.roomBlocked&&!localBlocks.has(unit.roomID)}));
 const complete=inventory.length>0&&inventory.every(unit=>housekeeping.has(unit.unitId))&&inventory.length===snapshot.counts.liveRoomUnits;
 return{inventory,complete,asOf:snapshot.asOf};
}

export function financialAccommodationReference(result:CanonicalResult<DailyFinancialFact>):AccommodationReference{
 const fact=result.data;return{propertyId:fact.property.id,date:fact.date,currency:fact.currency,roomRevenue:fact.revenue.roomRevenue,asOf:result.sync.syncedAt,freshness:fact.sources.cloudbeds.status==="UNAVAILABLE"||fact.sources.cloudbeds.status==="AUTH_REQUIRED"?"UNAVAILABLE":result.sync.freshness==="STALE"||result.sync.ageMs>(fact.date===today()?TTL:6*60*60_000)?"LAST_CONFIRMED":"CURRENT"};
}

/** Uses retained DFR truth without invoking a finance refresh, cash workflow or provider mutation. */
export async function readAccommodationReference(date:string):Promise<AccommodationReference>{
 const sources=await readCanonicalDataMany<unknown>(["finance-today",`reporting-${date}`,`financial-daily-${date}`],PROPERTY_ID);
 const pulse=sources.get("finance-today") as CanonicalResult<CloudbedsFinancialPulse>|undefined,report=sources.get(`reporting-${date}`) as CanonicalResult<CloudbedsRevenueReporting>|undefined,fact=sources.get(`financial-daily-${date}`) as CanonicalResult<DailyFinancialFact>|undefined;
 const selected=pulse?.data.date===date?{result:pulse,value:pulse.data.revenueReporting.today.roomRevenue,status:pulse.data.revenueReporting.status}:report?.data.date===date?{result:report,value:report.data.today.roomRevenue,status:report.data.status}:fact?.data.date===date?{result:fact,value:fact.data.revenue.roomRevenue,status:fact.data.sources.cloudbeds.status}:null;
 return{propertyId:PROPERTY_ID,date,currency:CURRENCY,roomRevenue:selected?.value??null,asOf:selected?.result.sync.syncedAt??null,freshness:!selected||!["LIVE","PARTIAL"].includes(selected.status)?"UNAVAILABLE":selected.result.sync.ageMs>(date===today()?TTL:6*60*60_000)?"LAST_CONFIRMED":"CURRENT"};
}

async function loadDay(reference:AccommodationReference){
 const asOf=new Date().toISOString(),[assigned,transactions,inventory]=await Promise.allSettled([assignments(reference.date),posted(reference.date),currentInventory(reference.date)]);
 const issue=(name:string,result:PromiseRejectedResult):AccommodationIssue=>({code:"SOURCE_INCOMPLETE",population:[],message:`${name}: ${result.reason instanceof Error?result.reason.message:"required evidence unavailable"}`});
 const errors=[...(assigned.status==="rejected"?[issue("Dated sold inventory",assigned)]:[]),...(transactions.status==="rejected"?[issue("Posted room revenue",transactions)]:[]),...(inventory.status==="rejected"?[issue("Sellable inventory",inventory)]:[])];
 return buildAccommodationDay({reference,serviceState:reference.date===today()?"OPEN":"CLOSED",asOf:inventory.status==="fulfilled"&&inventory.value.asOf&&reference.date===today()?inventory.value.asOf:asOf,assignments:assigned.status==="fulfilled"?assigned.value.assignments:[],assignmentsComplete:assigned.status==="fulfilled",unassignedUnits:assigned.status==="fulfilled"?assigned.value.unassignedUnits:0,revenueLines:transactions.status==="fulfilled"?transactions.value.revenueLines:[],revenueComplete:transactions.status==="fulfilled"&&transactions.value.complete,inventory:inventory.status==="fulfilled"?inventory.value.inventory:null,inventoryComplete:inventory.status==="fulfilled"&&inventory.value.complete,issues:[...errors,...(transactions.status==="fulfilled"?transactions.value.issues:[])]});
}

export async function getAccommodationPerformance(reference:AccommodationReference,allowSourceRead=true):Promise<AccommodationPerformance>{
 if(!validServiceDate(reference.date))throw new Error("Accommodation service date must be YYYY-MM-DD.");
 const state=reference.date>today()?"BOOKED":reference.date===today()?"OPEN":"CLOSED";
 if(state==="BOOKED")return unavailableAccommodation(reference,state,"Exact forward booked category revenue is not established; no rate × inventory estimate is used.");
 const retained=await readCanonicalData<AccommodationPerformance>(DOMAIN(reference.date),PROPERTY_ID);
 if(!allowSourceRead){
  if(!retained)return unavailableAccommodation(reference,state,`Category evidence is not retained for this day. Live reconstruction is limited to ${MAX_ACCOMMODATION_LIVE_DAYS} selected days per request.`);
  return reconcileAccommodationReference({...retained.data,serviceState:state,freshness:retained.sync.ageMs>TTL?"LAST_CONFIRMED":retained.data.freshness},reference);
 }
 try{
  const result=await getCanonicalData<AccommodationPerformance>({domain:DOMAIN(reference.date),source:"CLOUDBEDS_POSTED_TRANSACTIONS+DATED_ASSIGNMENTS",propertyId:PROPERTY_ID,ttlMs:TTL,staleIfErrorMs:30*60_000,force:Boolean(retained&&retained.data.serviceState!==state),serviceDate:value=>value.startDate,loader:()=>loadDay(reference)});
  return reconcileAccommodationReference({...result.data,serviceState:state,freshness:result.sync.freshness==="STALE"?"LAST_CONFIRMED":result.data.freshness},reference);
 }catch(error){return unavailableAccommodation(reference,state,error instanceof Error?error.message:"Category accommodation source unavailable.");}
}

export async function getOverviewAccommodationPerformance(){
 const date=today(),yesterday=shift(date,-1),references=await Promise.all([readAccommodationReference(date),readAccommodationReference(yesterday)]);
 const [current,closed]=await Promise.all(references.map(reference=>getAccommodationPerformance(reference)));
 return{ok:true as const,today:current,yesterday:closed};
}
