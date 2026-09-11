import {operatingDateFor} from "@/domain/operating-day";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS=366;
const HOUSE_TIME_ZONE="America/Mexico_City";

export const OPERATIONAL_REPORTING_BASIS={
 id:"CLOUDBEDS_07_00_OPERATING_CHECKPOINT_V1",
 version:1,
 timeZone:HOUSE_TIME_ZONE,
 checkpointLocalTime:"07:00",
 definitions:{
  guestsInHouse:"Guests Cloudbeds authoritatively reports as checked in when House OS obtains the first LIVE source observation at or after the 07:00 operating-day checkpoint. This is a guest-day observation, not a unique-guest count.",
  arrivals:"Reservations whose Cloudbeds check-in date is the operating date, counted at the same checkpoint.",
  departures:"Reservations whose Cloudbeds check-out date is the operating date, counted at the same checkpoint.",
  occupiedUnits:"Physical room or bed units Cloudbeds authoritatively reports occupied at the same checkpoint.",
 },
} as const;

export type OperationalReportingValues={guestsInHouse:number|null;arrivals:number|null;departures:number|null;occupiedUnits:number|null};
export type OperationalReportingCompleteness="COMPLETE"|"UNAVAILABLE";
export type OperationalReportingCheckpoint={
 schemaVersion:1;
 propertyId:string;
 operatingDate:string;
 capturedAt:string;
 measurementBasis:typeof OPERATIONAL_REPORTING_BASIS;
 source:{name:"CLOUDBEDS_PMS";domain:"pms-today";serviceDate:string|null;sourceObservedAt:string|null;syncedAt:string|null;revision:number|null;freshness:"LIVE"|"STALE"|"UNAVAILABLE"};
 completeness:OperationalReportingCompleteness;
 issue:string|null;
 values:OperationalReportingValues;
};
export type OperationalReportingRangeDay={date:string;status:OperationalReportingCompleteness|"MISSING";checkpoint:OperationalReportingCheckpoint|null};

const scopeFor=(date:string,propertyId=PROPERTY_ID)=>`operational-reporting-daily:${propertyId}:${date}`;
const emptyValues=():OperationalReportingValues=>({guestsInHouse:null,arrivals:null,departures:null,occupiedUnits:null});
const dayMs=86_400_000;
const dateValue=(date:string)=>Date.parse(`${date}T00:00:00.000Z`);

function localParts(at:Date){return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:HOUSE_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(at).filter(part=>part.type!=="literal").map(part=>[part.type,part.value]));}
export function checkpointWindowOpen(operatingDate:string,at=new Date()){
 const parts=localParts(at),localDate=`${parts.year}-${parts.month}-${parts.day}`;
 return operatingDateFor(at)===operatingDate&&localDate===operatingDate&&Number(parts.hour)>=7;
}
export function reportingCheckpoint(value:unknown,date?:string):OperationalReportingCheckpoint|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<OperationalReportingCheckpoint>;
 if(row.schemaVersion!==1||typeof row.propertyId!=="string"||typeof row.operatingDate!=="string"||typeof row.capturedAt!=="string")return null;
 if(date&&row.operatingDate!==date)return null;
 if(row.completeness!=="COMPLETE"&&row.completeness!=="UNAVAILABLE")return null;
 if(!row.values||!row.source||row.measurementBasis?.id!==OPERATIONAL_REPORTING_BASIS.id)return null;
 return row as OperationalReportingCheckpoint;
}
function validCount(value:unknown):value is number{return typeof value==="number"&&Number.isFinite(value)&&value>=0&&Number.isInteger(value);}
function completeRecord(input:{operatingDate:string;capturedAt:string;data:Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>["data"];sync:Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>["sync"]}):OperationalReportingCheckpoint{
 return{schemaVersion:1,propertyId:PROPERTY_ID,operatingDate:input.operatingDate,capturedAt:input.capturedAt,measurementBasis:OPERATIONAL_REPORTING_BASIS,source:{name:"CLOUDBEDS_PMS",domain:"pms-today",serviceDate:input.sync.serviceDate,sourceObservedAt:input.data.asOf,syncedAt:input.sync.syncedAt,revision:input.sync.revision,freshness:"LIVE"},completeness:"COMPLETE",issue:null,values:{guestsInHouse:input.data.counts.inHouseGuests,arrivals:input.data.counts.arrivals,departures:input.data.counts.departures,occupiedUnits:input.data.counts.occupiedUnits}};
}
function unavailableRecord(operatingDate:string,capturedAt:string,issue:string,source?:Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>):OperationalReportingCheckpoint{
 return{schemaVersion:1,propertyId:PROPERTY_ID,operatingDate,capturedAt,measurementBasis:OPERATIONAL_REPORTING_BASIS,source:{name:"CLOUDBEDS_PMS",domain:"pms-today",serviceDate:source?.sync.serviceDate??null,sourceObservedAt:source?.data.asOf??null,syncedAt:source?.sync.syncedAt??null,revision:source?.sync.revision??null,freshness:source?.sync.freshness??"UNAVAILABLE"},completeness:"UNAVAILABLE",issue,values:emptyValues()};
}
async function persistCheckpoint(candidate:OperationalReportingCheckpoint,actor:string){
 const scope=scopeFor(candidate.operatingDate);
 for(let attempt=0;attempt<4;attempt++){
  const current=await getSharedDocument(scope),prior=reportingCheckpoint(current?.state,candidate.operatingDate);
  if(prior?.completeness==="COMPLETE")return prior;
  if(prior?.completeness==="UNAVAILABLE"&&candidate.completeness==="UNAVAILABLE")return prior;
  const saved=await saveSharedDocument(scope,candidate,current?.revision||0,actor);
  if(saved.ok)return candidate;
 }
 throw new Error("Daily operational reporting checkpoint changed during capture.");
}

export async function captureOperationalReportingCheckpoint(operatingDate:string,actor="SYSTEM · Daily operational reporting",at=new Date()){
 if(!DATE.test(operatingDate))throw new Error("A valid operating date is required.");
 if(!checkpointWindowOpen(operatingDate,at))return{status:"NOT_DUE" as const,checkpoint:null};
 const capturedAt=at.toISOString(),boundary=Date.parse(`${operatingDate}T13:00:00.000Z`);
 let source:Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>;
 try{source=await getCanonicalCloudbedsToday(true);}catch(error){
  const issue=error instanceof Error?`Cloudbeds checkpoint unavailable: ${error.message}`:"Cloudbeds checkpoint unavailable.";
  return{status:"UNAVAILABLE" as const,checkpoint:await persistCheckpoint(unavailableRecord(operatingDate,capturedAt,issue),actor)};
 }
 let issue:string|null=null;
 const syncedAt=Date.parse(source.sync.syncedAt),observedAt=Date.parse(source.data.asOf);
 if(source.sync.freshness!=="LIVE")issue="Cloudbeds checkpoint is not LIVE.";
 else if(source.data.date!==operatingDate||source.sync.serviceDate!==operatingDate)issue=`Cloudbeds service date does not match ${operatingDate}.`;
 else if(!Number.isFinite(syncedAt)||!Number.isFinite(observedAt)||syncedAt<boundary||observedAt<boundary)issue="Cloudbeds observation predates the 07:00 operating checkpoint.";
 else if(![source.data.counts.inHouseGuests,source.data.counts.arrivals,source.data.counts.departures,source.data.counts.occupiedUnits].every(validCount))issue="Cloudbeds checkpoint counts are incomplete or invalid.";
 if(issue)return{status:"UNAVAILABLE" as const,checkpoint:await persistCheckpoint(unavailableRecord(operatingDate,capturedAt,issue,source),actor)};
 return{status:"COMPLETE" as const,checkpoint:await persistCheckpoint(completeRecord({operatingDate,capturedAt,data:source.data,sync:source.sync}),actor)};
}

function datesBetween(startDate:string,endDate:string){
 if(!DATE.test(startDate)||!DATE.test(endDate))throw new Error("Valid start and end dates are required.");
 const start=dateValue(startDate),end=dateValue(endDate);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)throw new Error("The reporting date range is invalid.");
 const days=Math.floor((end-start)/dayMs)+1;
 if(days>MAX_RANGE_DAYS)throw new Error(`The reporting date range cannot exceed ${MAX_RANGE_DAYS} days.`);
 return Array.from({length:days},(_,index)=>new Date(start+index*dayMs).toISOString().slice(0,10));
}
export async function readOperationalReportingRange(startDate:string,endDate:string){
 const dates=datesBetween(startDate,endDate);
 const documents=await Promise.all(dates.map(date=>getSharedDocument(scopeFor(date))));
 const rows:OperationalReportingRangeDay[]=dates.map((date,index)=>{const checkpoint=reportingCheckpoint(documents[index]?.state,date);return{date,status:checkpoint?.completeness??"MISSING",checkpoint};});
 const complete=rows.filter(row=>row.status==="COMPLETE"&&row.checkpoint);
 const allComplete=complete.length===rows.length;
 return{schemaVersion:1,propertyId:PROPERTY_ID,startDate,endDate,measurementBasis:OPERATIONAL_REPORTING_BASIS,days:rows,missingDates:rows.filter(row=>row.status==="MISSING").map(row=>row.date),unavailableDates:rows.filter(row=>row.status==="UNAVAILABLE").map(row=>row.date),summary:{completeDays:complete.length,requestedDays:rows.length,guestDayObservations:allComplete?complete.reduce((sum,row)=>sum+(row.checkpoint?.values.guestsInHouse||0),0):null,guestDayObservationDefinition:"Sum of daily 07:00 guests-in-house observations; never a unique-guest count."}};
}
