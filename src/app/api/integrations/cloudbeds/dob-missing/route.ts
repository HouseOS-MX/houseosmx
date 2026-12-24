import {staleTime} from '@/domain/cloudbeds-display';
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {getCloudbedsCheckInActors,readCloudbedsCheckInTracking} from "@/server/cloudbeds-checkin-audit";
import {getRequirementByKey,listOperationalEvents} from '@/server/binding-store';
import {requirementKey} from '@/domain/requirement';
import {apapachoDobCaptureStandardV1} from '@/config/properties/apapacho-dob-capture-standard';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const headers={"cache-control":"no-store"};

/** Bound a read even when a storage adapter does not support cancellation. */
async function bounded<T>(work:Promise<T>,signal:AbortSignal,milliseconds:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 let fail:()=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{
  fail=()=>reject(new DOMException('DOB detail read cancelled.','AbortError'));
  signal.addEventListener('abort',fail,{once:true});
  if(signal.aborted)fail();
  timer=setTimeout(()=>reject(new Error('DOB detail read timed out. Retry DOB details.')),milliseconds);
 });
 try{return await Promise.race([work,stopped])}
 finally{clearTimeout(timer);signal.removeEventListener('abort',fail)}
}

async function optional<T>(read:(signal:AbortSignal)=>Promise<T>,fallback:T,request:Request){
 const controller=new AbortController(),signal=AbortSignal.any([request.signal,controller.signal]);
 try{return{available:true,value:await bounded(read(signal),signal,4000)}}
 catch{return{available:false,value:fallback}}
 finally{controller.abort()}
}

/** Only retrieve existing receipts. Opening details never evaluates or writes governance. */
async function storedGovernance(){
 const standard=apapachoDobCaptureStandardV1;
 const key=requirementKey({propertyId:PROPERTY_ID,source:'SYSTEM',sourceRef:'dob-capture-current',subjectType:'HOUSE',subjectId:'dob-capture-current',standardId:standard.id,standardVersion:1});
 const requirement=await getRequirementByKey(key);
 if(!requirement||requirement.propertyId!==PROPERTY_ID)return null;
 const events=await listOperationalEvents({entityType:'STANDARD',entityId:standard.id,limit:20});
 const audit=events.find(row=>row.propertyId===PROPERTY_ID&&row.eventType==='STANDARD_AUDIT_RECORDED'&&row.payload.standardVersion===1);
 const count=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=0?value:null;
 return{id:requirement.id,standardId:standard.id,standardVersion:1,status:requirement.status,auditResult:typeof audit?.payload.result==='string'?audit.payload.result:'NOT_RECORDED',missing:count(audit?.payload.failedPopulation),unknown:count(audit?.payload.unknownPopulation),freshness:'LAST_RECORDED',asOf:audit?.occurredAt??requirement.updatedAt};
}

export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers});
 if(!await userHasPermissionResolved(user,"GUEST_VIEW",PROPERTY_ID))return permissionDenied("GUEST_VIEW");
 const url=new URL(request.url),date=birthdayCalendarDate(new Date().toISOString()),view=url.searchParams.get('view');
 if(url.searchParams.has('date')&&url.searchParams.get('date')!==date)return Response.json({ok:false,error:'DOB details are restricted to the current calendar date. Reopen details.'},{status:400,headers});
 if(view&&view!=='attribution')return Response.json({ok:false,error:'Unknown DOB detail view.'},{status:400,headers});
 try{
  if(request.signal.aborted)throw new DOMException('DOB detail read cancelled.','AbortError');
  // This reader reconciles retained DOB evidence with current PMS membership.
  // It makes no guest-history, nationality, provider-refresh or governance calls.
  const projection=await bounded(readCurrentDobCoverage(date),request.signal,12000);
  const coverage={...projection.coverage,dobCoverage:projection.coverage};
  const current=frontDeskDobCoverage({date,guestDataCoverage:coverage},date,Date.now());
  if(!current.value){
   const past=current.historical;
   if(past&&!view){
    // Historical counts only. Keep the failed live read and never serve expired identities.
    return Response.json({ok:false,error:`STALE · ${staleTime(past.populationAsOf)} CDMX · ${past.dobKnown}/${past.expectedGuests} DOBs · ${past.dobUnknown} gaps (${past.dobIdentifiedMissing} missing DOBs, ${past.dobUnresolved} unresolved profiles). In-house confirmation expired. Names will return after Cloudbeds confirms the roster.`},{status:502,headers});
   }
   throw new Error(current.message);
  }
  const missing=[...projection.missingGuests].sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName));
  const basis={populationAsOf:coverage.populationAsOf,dobEvidenceAsOf:coverage.dobEvidenceAsOf,dobAttemptAsOf:coverage.dobAttemptAsOf};
  if(view==='attribution'){
   const [actors,tracking,governed]=await Promise.all([
    optional(signal=>getCloudbedsCheckInActors(missing.map(guest=>guest.reservationID),{signal}),{},request),
    optional(signal=>readCloudbedsCheckInTracking(signal),{status:'UNAVAILABLE' as const},request),
    optional(()=>storedGovernance(),null,request),
   ]);
   return Response.json({ok:true,propertyId:PROPERTY_ID,date,asOf:new Date().toISOString(),basis,actors:actors.value,attributionStatus:actors.available?'AVAILABLE':'UNAVAILABLE',tracking:{...tracking.value,detail:tracking.available?'Existing tracking configuration read without changes.':'Tracking could not be confirmed; existing configuration is unchanged.'},governedRequirement:governed.value,governanceStatus:governed.available?'AVAILABLE':'UNAVAILABLE'},{headers});
  }
  const missingGuests=missing.map(guest=>({
   reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,checkIn:guest.checkIn,checkOut:guest.checkOut,dobStatus:"MISSING" as const,
   reservationContext:projection.reservationContexts?.[guest.reservationID],
   checkInAudit:{reservationID:guest.reservationID,checkedInAt:null,actorType:null,actorID:null,actorName:null,attribution:"UNAVAILABLE" as const},
  }));
  return Response.json({
   ok:true,propertyId:PROPERTY_ID,date,asOf:new Date().toISOString(),source:"CLOUDBEDS_PMS",coverage,missingGuests,unresolvedReservations:projection.unresolvedReservations,
   identifiedMissingCount:missingGuests.length,unattributedMissingCount:coverage.dobUnresolved,unresolvedDobCount:coverage.dobUnresolved,
   roster:{source:"canonical-dob-snapshot",rows:projection.guests.length,expectedGuests:coverage.expectedGuests,shortfall:coverage.profileMissing,status:coverage.sourceStatus,lastAttemptAt:coverage.dobAttemptAsOf},
   attributionStatus:'PENDING',tracking:{status:'NOT_CHECKED',detail:'Optional tracking read pending; configuration is unchanged.'},governedRequirement:null,
  },{headers});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"DOB detail unavailable."},{status:request.signal.aborted?499:502,headers});
 }
}
