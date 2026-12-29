import {retiredDeskCase} from '@/domain/automatic-desk-alerts';
import {readCurrentHouseFields} from '@/server/operational-read-projections';
import {guestHandoffProof,routeGuestCaseCause} from '@/server/guest-case-handoff';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {CONDUCT_CATEGORY,type CaseTransition} from "@/domain/guest-case-lifecycle";
import {conductResolutionPermission} from '@/domain/front-desk-guest-resolution';
import {withActionTiming} from "@/server/action-timing";
import {listAllRequirements} from '@/server/binding-store';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import type {GuestRecoveryAction} from "@/domain/guest-recovery";
import type {GuestCase} from "@/domain/types";
import {isGuestConductOffense,type GuestConductAction,type GuestConductLevel} from "@/domain/guest-conduct";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {PastStayNotConfirmed,actOnGuestCase,actOnGuestConductCase,createGuestCase,createGuestConductCase,GuestCaseFollowUpPending,listGuestCases,type CreateGuestCaseInput} from "@/server/guest-case-service";
import {sessionUser} from "@/server/house-store";
import {readCanonicalData} from '@/server/canonical-data';
import {guestCareDepartures,validGuestCheckoutDay} from "@/server/cloudbeds";
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {noShowCurrentAssessment,noShowSourceFromToday} from '@/domain/no-show-current';

export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
async function auth(){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return{user:null,profile:null,response:Response.json({ok:false,error:"Authentication required."},{status:401})};const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};return{user,profile,response:null};}
const any=(profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>,permissions:Permission[])=>permissions.some(permission=>hasPermission(profile,permission));

function conductCapabilities(profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>){
 return {
  report:hasPermission(profile,'GUEST_CONDUCT_REPORT'), evidence:hasPermission(profile,'GUEST_CONDUCT_EVIDENCE_ADD'),
  level1:hasPermission(profile,'GUEST_CONDUCT_LEVEL1_ACTION'), finalWarning:hasPermission(profile,'GUEST_CONDUCT_FINAL_WARNING'),
  classify:hasPermission(profile,'GUEST_CONDUCT_CLASSIFY'), removal:hasPermission(profile,'GUEST_CONDUCT_REMOVAL_OUTCOME'),
  blacklistReview:hasPermission(profile,'GUEST_CONDUCT_BLACKLIST_REVIEW')
 };
}

async function arrivalContext(cases:GuestCase[]){
 if(!cases.some(row=>row.category==='No-show'))return {operatingDate:null,source:null};
 const [house,today]=await Promise.all([
  readCurrentHouseFields([]).catch(()=>null),
  readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY_ID).catch(()=>null)
 ]);
 const operatingDate=(house?.state as {operatingDate?:string}|undefined)?.operatingDate||null;
 return {operatingDate,source:noShowSourceFromToday(today?{...today.data,sync:today.sync}:null,operatingDate)};
}

function queueEntry(row:GuestCase,linked:Awaited<ReturnType<typeof listAllRequirements>>,context:Awaited<ReturnType<typeof arrivalContext>>){
 return {sourceRef:row.id,...guestCareQueueTreatment(row,linked,context),
  ...(row.category==='No-show'?{arrivalAssessment:noShowCurrentAssessment(row,context)}:{})};
}

export async function GET(request:Request){
 const access=await auth();
 if(access.response||!access.profile)return access.response!;
 if(!any(access.profile,["GUEST_CASE_VIEW","GUEST_VIEW"]))return permissionDenied("GUEST_CASE_VIEW");
 const headers={'cache-control':'no-store'};
 try{
  const params=new URL(request.url).searchParams,caseId=params.get('caseId');
  if(params.has("checkoutDate")){
   if(!hasPermission(access.profile,"DEPARTURES_VIEW"))return permissionDenied("DEPARTURES_VIEW");
   if(!hasPermission(access.profile,"RESERVATION_DETAIL_VIEW"))return permissionDenied("RESERVATION_DETAIL_VIEW");
   if(!any(access.profile,["GUEST_CASE_CREATE","GUEST_ISSUE_LOG","GUEST_REQUEST_LOG","GUEST_CONDUCT_REPORT"]))return permissionDenied("GUEST_ISSUE_LOG");
   const day=params.get("checkoutDate")!;
   if(!validGuestCheckoutDay(day))return Response.json({ok:false,error:"Choose a valid checkout date through today."},{status:400,headers});
   try{return Response.json({ok:true,departures:await guestCareDepartures(day)},{headers})}
   catch{return Response.json({ok:false,error:"Cloudbeds could not confirm departures. Try again."},{status:503,headers})}
  }
  if(caseId!==null){
   const matches=(await listGuestCases()).filter(row=>row.id===caseId);
   if(!caseId||matches.length!==1)return Response.json({ok:false,error:'The requested case could not be identified.'},{status:matches.length>1?409:404,headers});
   const caseRecord=matches[0];
   if(params.get('view')!=='detail')return Response.json({ok:true,propertyId:PROPERTY_ID,caseRecord,...(caseRecord.operationalHandoff?{handoff:await guestHandoffProof(caseRecord)}:{})},{headers});
   const [linked,context]=await Promise.all([listAllRequirements({propertyId:PROPERTY_ID,linkedGuestCaseId:caseId}),arrivalContext(matches)]);
   return Response.json({ok:true,propertyId:PROPERTY_ID,caseRecord,queueEntry:queueEntry(caseRecord,linked,context),conductCapabilities:conductCapabilities(access.profile)},{headers});
  }
  const [savedCases,requirements]=await Promise.all([listGuestCases(),listAllRequirements({propertyId:PROPERTY_ID})]);
  const cases=savedCases.filter(row=>!retiredDeskCase(row));
  const context=await arrivalContext(cases);
  const queue=cases.map(row=>queueEntry(row,requirements.filter(r=>r.sourceRef===row.id||r.guestCaseId===row.id),context));
  return Response.json({ok:true,cases,queue,conductCapabilities:conductCapabilities(access.profile)},{headers});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest care unavailable."},{status:503,headers});}
}

function checkoutDateRejected(row:Record<string,unknown>,error:unknown):error is PastStayNotConfirmed{
 return Object.hasOwn(row,"checkoutDate")&&error instanceof PastStayNotConfirmed;
}
async function postUntimed(request:Request){
 const access=await auth();if(access.response||!access.user||!access.profile)return access.response!;
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Guest care action body is required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action);
 try{
  const checkoutDate=Object.hasOwn(row,"checkoutDate")?text(row.checkoutDate):undefined;
  if(checkoutDate!==undefined){
   if(!hasPermission(access.profile,"DEPARTURES_VIEW"))return permissionDenied("DEPARTURES_VIEW");
   if(!hasPermission(access.profile,"RESERVATION_DETAIL_VIEW"))return permissionDenied("RESERVATION_DETAIL_VIEW");
   if(!validGuestCheckoutDay(checkoutDate))return Response.json({ok:false,error:"Check the checkout date."},{status:400});
  }
  if(action==="CREATE"){
   if(!any(access.profile,["GUEST_CASE_CREATE","GUEST_ISSUE_LOG","GUEST_REQUEST_LOG"]))return permissionDenied("GUEST_CASE_CREATE");
   const severity=text(row.severity) as GuestCase["severity"];const input:CreateGuestCaseInput={checkoutDate,intake:row.intake as CreateGuestCaseInput["intake"],requestId:text(row.requestId)||undefined,guest:text(row.guest),reservationID:text(row.reservationID),category:text(row.category),severity,detail:text(row.detail),immediateAction:text(row.immediateAction)||undefined,guestOwner:text(row.guestOwner)||"Reception",opsOwner:text(row.opsOwner)||"Reception",containment:Boolean(row.containment),roomId:text(row.roomId)||undefined,location:text(row.location)||undefined,blockedUnitIds:Array.isArray(row.blockedUnitIds)?row.blockedUnitIds.filter((value):value is string=>typeof value==="string"):undefined};const caseRecord=await createGuestCase(input,access.user);return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  if(action==="CREATE_CONDUCT"){
   if(!hasPermission(access.profile,"GUEST_CONDUCT_REPORT"))return permissionDenied("GUEST_CONDUCT_REPORT");
   if(Object.hasOwn(row,"severity")||Object.hasOwn(row,"policyLevel"))return Response.json({ok:false,error:"Staff report the offense and facts; House OS assigns the policy level."},{status:400});
   const offense=text(row.offense);if(!isGuestConductOffense(offense))return Response.json({ok:false,error:"A governed conduct offense is required."},{status:400});
   const qualifiers=row.qualifiers&&typeof row.qualifiers==="object"&&!Array.isArray(row.qualifiers)?Object.fromEntries(Object.entries(row.qualifiers as Record<string,unknown>).filter((entry):entry is [string,string]=>typeof entry[1]==="string")):undefined;
   const caseRecord=await createGuestConductCase({intake:row.intake as CreateGuestCaseInput["intake"],requestId:text(row.requestId)||undefined,...(checkoutDate?{checkoutDate,guest:text(row.guest)}:{}),reservationID:text(row.reservationID),offense,qualifiers,detail:text(row.detail),occurredAt:text(row.occurredAt),roomId:text(row.roomId)||undefined,location:text(row.location)||undefined},access.user);return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  const id=text(row.id);if(!id)return Response.json({ok:false,error:"Guest case ID is required."},{status:400});
  if(["RECORD_VERBAL_WARNING","RECORD_FINAL_WARNING","ADD_EVIDENCE_REFERENCE","ADD_WITNESS_REFERENCE","CLASSIFY","RECORD_REMOVAL_OUTCOME","RECORD_EMERGENCY_RESPONSE","REFER_BLACKLIST_REVIEW","RECORD_BLACKLIST_REVIEW","RESOLVE_CONDUCT","REOPEN_CASE","RECLASSIFY_CASE"].includes(action)){
   const target=["RESOLVE_CONDUCT","REOPEN_CASE","RECLASSIFY_CASE"].includes(action)?(await listGuestCases()).find(x=>x.id===id):undefined;
   const permission:Permission=action==="REOPEN_CASE"||action==="RECLASSIFY_CASE"?"GUEST_CONDUCT_CLASSIFY":action==="RESOLVE_CONDUCT"?conductResolutionPermission(target):action==="RECORD_VERBAL_WARNING"?"GUEST_CONDUCT_LEVEL1_ACTION":action==="RECORD_FINAL_WARNING"?"GUEST_CONDUCT_FINAL_WARNING":action==="ADD_EVIDENCE_REFERENCE"||action==="ADD_WITNESS_REFERENCE"?"GUEST_CONDUCT_EVIDENCE_ADD":action==="CLASSIFY"?"GUEST_CONDUCT_CLASSIFY":action==="REFER_BLACKLIST_REVIEW"||action==="RECORD_BLACKLIST_REVIEW"?"GUEST_CONDUCT_BLACKLIST_REVIEW":"GUEST_CONDUCT_REMOVAL_OUTCOME";
   if(!hasPermission(access.profile,permission))return permissionDenied(permission);
   if(!Number.isSafeInteger(row.expectedVersion)||Number(row.expectedVersion)<0||!text(row.operationId))return Response.json({ok:false,error:"Refresh the case: operation ID and expected case version are required."},{status:400});
   let conductAction:CaseTransition;
   if(action==="RECLASSIFY_CASE"){if(row.category!==CONDUCT_CATEGORY&&row.category!=="Safety")return Response.json({ok:false,error:"Unsupported category transition."},{status:400});const offense=text(row.offense);if(offense&&!isGuestConductOffense(offense))return Response.json({ok:false,error:"Invalid offense."},{status:400});conductAction={type:"RECLASSIFY_CASE",category:row.category,reason:text(row.reason),evidenceReference:text(row.evidenceReference),offense:offense?offense as import("@/domain/guest-conduct").GuestConductOffense:undefined,occurredAt:text(row.occurredAt)};}
   else if(action==="RESOLVE_CONDUCT"||action==="REOPEN_CASE")conductAction={type:action,note:text(row.note)};
   else if(action==="CLASSIFY"){const level=Number(row.level) as GuestConductLevel;if(![1,2,3,4].includes(level))return Response.json({ok:false,error:"Management classification must be Level 1, 2, 3, or 4."},{status:400});conductAction={type:"CLASSIFY",level,reason:text(row.reason)};}
   else conductAction={type:action as Exclude<GuestConductAction["type"],"CLASSIFY">,note:text(row.note)} as GuestConductAction;
   const caseRecord=await actOnGuestConductCase(id,conductAction,access.user,{operationId:text(row.operationId),expectedVersion:Number(row.expectedVersion)});return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  if(action==="START_CARE"||action==="ROUTE_OPERATIONAL_CAUSE"||action==="MARK_OPERATIONAL_RESTORED"){
   if(!any(access.profile,["GUEST_CASE_EDIT","SHIFT_EXECUTION"]))return permissionDenied("SHIFT_EXECUTION");
   if(action==='ROUTE_OPERATIONAL_CAUSE'){
    if(!hasPermission(access.profile,'FRONT_DESK_VIEW')||!hasPermission(access.profile,'SHIFT_EXECUTION'))return permissionDenied('FRONT_DESK_VIEW');
    if(!any(access.profile,['GUEST_CASE_VIEW','GUEST_VIEW']))return permissionDenied('GUEST_CASE_VIEW');
    if(!Number.isSafeInteger(row.expectedVersion)||Number(row.expectedVersion)<0||!text(row.operationId)||!text(row.recipientPersonId)||text(row.instruction).length<5)return Response.json({ok:false,error:'Choose an eligible recipient, describe the work, and refresh the case before sending.'},{status:400});
    const caseRecord=await routeGuestCaseCause(id,{recipientPersonId:text(row.recipientPersonId),instruction:text(row.instruction)},access.user,{operationId:text(row.operationId),expectedVersion:Number(row.expectedVersion)});
    return Response.json({ok:true,caseRecord,handoff:await guestHandoffProof(caseRecord)},{headers:{'cache-control':'no-store'}});
   }
   const lifecycleAction:GuestRecoveryAction=action==="START_CARE"?{type:"START_CARE"}:{type:"MARK_OPERATIONAL_RESTORED",note:text(row.note),followUpDue:text(row.followUpDue)};const caseRecord=await actOnGuestCase(id,lifecycleAction,access.user,{operationId:text(row.operationId),expectedVersion:Number(row.expectedVersion)});return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  if(action==="CLOSE_GUEST_CASE"){
   if(!any(access.profile,["GUEST_CASE_VIEW","GUEST_VIEW"]))return permissionDenied("GUEST_CASE_VIEW");
   if(!any(access.profile,["GUEST_FOLLOWUP_RESOLVE","SERVICE_RECOVERY_RECORD","GUEST_CASE_CLOSE"]))return permissionDenied("GUEST_CASE_CLOSE");
   if(row.outcome!=="HANDLED_AT_DESK"&&row.outcome!=="GUEST_CONFIRMED_RECOVERY")return Response.json({ok:false,error:"Choose the actual case outcome."},{status:400});
   if(!Number.isSafeInteger(row.expectedVersion)||Number(row.expectedVersion)<0||!text(row.operationId))return Response.json({ok:false,error:"Refresh the case before closing it."},{status:400});
   const saved=await actOnGuestCase(id,{type:"CLOSE_GUEST_CASE",outcome:row.outcome,note:text(row.note)},access.user,{operationId:text(row.operationId),expectedVersion:Number(row.expectedVersion)});
   return Response.json({ok:true,caseRecord:saved},{headers:{"cache-control":"no-store"}});
  }
  if(action==="COMPLETE_FOLLOW_UP"){
   if(!any(access.profile,["GUEST_FOLLOWUP_RESOLVE","SERVICE_RECOVERY_RECORD","GUEST_CASE_CLOSE"]))return permissionDenied("GUEST_FOLLOWUP_RESOLVE");
   const outcome=text(row.outcome) as "RECOVERED"|"NOT_RECOVERED";const caseRecord=await actOnGuestCase(id,{type:"COMPLETE_FOLLOW_UP",outcome,note:text(row.note),nextFollowUpDue:text(row.nextFollowUpDue)||undefined},access.user,{operationId:text(row.operationId),expectedVersion:Number(row.expectedVersion)});return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({ok:false,error:"Unknown Guest Care action."},{status:400});
 }catch(error){
  if(checkoutDateRejected(row,error))return Response.json({ok:false,stayRejected:true,error:error.message},{status:422,headers:{'cache-control':'no-store'}});
  if(error instanceof GuestCaseFollowUpPending)return Response.json({ok:false,persisted:true,followUpPending:true,caseRecord:error.caseRecord,error:error.message},{status:202,headers:{'cache-control':'no-store'}});return Response.json({ok:false,error:error instanceof Error?error.message:"Guest Care action failed."},{status:409});}
}

async function postHandler(request:Request){return withActionTiming(()=>postUntimed(request));}

export const POST=withHumanAttribution(postHandler);
