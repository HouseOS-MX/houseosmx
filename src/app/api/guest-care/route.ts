import {withActionTiming} from "@/server/action-timing";
import {listRequirements} from '@/server/binding-store';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import type {GuestRecoveryAction} from "@/domain/guest-recovery";
import type {GuestCase} from "@/domain/types";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {actOnGuestCase,createGuestCase,listGuestCases,type CreateGuestCaseInput} from "@/server/guest-case-service";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
async function auth(){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return{user:null,profile:null,response:Response.json({ok:false,error:"Authentication required."},{status:401})};const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};return{user,profile,response:null};}
const any=(profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>,permissions:Permission[])=>permissions.some(permission=>hasPermission(profile,permission));

export async function GET(){const access=await auth();if(access.response||!access.profile)return access.response!;if(!any(access.profile,["GUEST_CASE_VIEW","GUEST_VIEW"]))return permissionDenied("GUEST_CASE_VIEW");try{const [cases,requirements]=await Promise.all([listGuestCases(),listRequirements({propertyId:PROPERTY_ID,limit:1000})]);return Response.json({ok:true,cases,queue:cases.map(row=>({sourceRef:row.id,...guestCareQueueTreatment(row,requirements.filter(r=>r.sourceRef===row.id||r.guestCaseId===row.id))}))},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest care unavailable."},{status:503})}}

async function postUntimed(request:Request){
 const access=await auth();if(access.response||!access.user||!access.profile)return access.response!;
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Guest care action body is required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action);
 try{
  if(action==="CREATE"){
   if(!any(access.profile,["GUEST_CASE_CREATE","GUEST_ISSUE_LOG","GUEST_REQUEST_LOG"]))return permissionDenied("GUEST_CASE_CREATE");
   const severity=text(row.severity) as GuestCase["severity"];const input:CreateGuestCaseInput={guest:text(row.guest),reservationID:text(row.reservationID),category:text(row.category),severity,detail:text(row.detail),immediateAction:text(row.immediateAction)||undefined,guestOwner:text(row.guestOwner)||"Reception",opsOwner:text(row.opsOwner)||"Reception",containment:Boolean(row.containment),roomId:text(row.roomId)||undefined,location:text(row.location)||undefined,blockedUnitIds:Array.isArray(row.blockedUnitIds)?row.blockedUnitIds.filter((value):value is string=>typeof value==="string"):undefined};const caseRecord=await createGuestCase(input,access.user);return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  const id=text(row.id);if(!id)return Response.json({ok:false,error:"Guest case ID is required."},{status:400});
  if(action==="START_CARE"||action==="ROUTE_OPERATIONAL_CAUSE"||action==="MARK_OPERATIONAL_RESTORED"){
   if(!any(access.profile,["GUEST_CASE_EDIT","SHIFT_EXECUTION"]))return permissionDenied("SHIFT_EXECUTION");
   const lifecycleAction:GuestRecoveryAction=action==="START_CARE"?{type:"START_CARE"}:action==="ROUTE_OPERATIONAL_CAUSE"?{type:"ROUTE_OPERATIONAL_CAUSE"}:{type:"MARK_OPERATIONAL_RESTORED",note:text(row.note),followUpDue:text(row.followUpDue)};const caseRecord=await actOnGuestCase(id,lifecycleAction,access.user);return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  if(action==="COMPLETE_FOLLOW_UP"){
   if(!any(access.profile,["GUEST_FOLLOWUP_RESOLVE","SERVICE_RECOVERY_RECORD","GUEST_CASE_CLOSE"]))return permissionDenied("GUEST_FOLLOWUP_RESOLVE");
   const outcome=text(row.outcome) as "RECOVERED"|"NOT_RECOVERED";const caseRecord=await actOnGuestCase(id,{type:"COMPLETE_FOLLOW_UP",outcome,note:text(row.note),nextFollowUpDue:text(row.nextFollowUpDue)||undefined},access.user);return Response.json({ok:true,caseRecord},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({ok:false,error:"Unknown Guest Care action."},{status:400});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest Care action failed."},{status:409});}
}

export async function POST(request:Request){return withActionTiming(()=>postUntimed(request));}
