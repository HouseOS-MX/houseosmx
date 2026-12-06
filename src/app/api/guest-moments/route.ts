import {unavailableCelebrations} from '@/domain/birthday-celebration';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {readBirthdayCelebrations} from '@/server/birthday-celebration';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import type {GuestMomentActualContext,GuestMomentCompletionDisposition,GuestMomentFunction,GuestMomentRecord,GuestMomentSocialContext,GuestMomentWork} from "@/domain/guest-moments";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {addGuestMomentObservation,completeGuestMoment,decideGuestMoment,optOutGuestMomentRetention,readGuestMomentApprovalState} from "@/server/guest-moment-service";
import {birthdayPlanningMoment} from '@/server/birthday-activation-three-s';
import {readGuestMoments,savePreArrivalPlan} from "@/server/guest-moment-store";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const accessAllowed=(profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>hasPermission(profile,"GUEST_MOMENTS_VIEW")||hasPermission(profile,"BAR_VIEW");
async function access(){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return{user:null,profile:null,response:Response.json({ok:false,error:"Unauthorized"},{status:401})};const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};if(!accessAllowed(profile))return{user:null,profile:null,response:permissionDenied("GUEST_MOMENTS_VIEW")};return{user,profile,response:null};}
const sourceFunction=(role:string):GuestMomentFunction=>role==="Bar"||role==="Bar Manager"?"Bar":role==="Volunteer"?"Activities":role==="Owner"||role==="General Manager"||role==="Operations Manager"?"Management":"Front Desk";
const barEligible=(record:GuestMomentRecord)=>!record.celebrationForKey&&record.sourceFacts?.status?.trim().toLowerCase()==="checked_in"&&record.sourceFacts.birthdayInDays!==null&&record.sourceFacts.birthdayInDays!==undefined&&record.sourceFacts.birthdayInDays>=0&&record.sourceFacts.birthdayInDays<=1;
const projectState=(state:Record<string,GuestMomentRecord>,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>hasPermission(profile,"GUEST_MOMENTS_VIEW")?state:Object.fromEntries(Object.entries(state).filter(([,record])=>barEligible(record)).map(([key,{preArrivalPlan:_,...record}])=>[key,record]));

export async function GET(){const auth=await access();if(auth.response||!auth.profile)return auth.response!;try{const state=await readGuestMomentApprovalState();const celebrations=hasPermission(auth.profile,"GUEST_MOMENTS_VIEW")&&hasPermission(auth.profile,"GUEST_VIEW")?await readBirthdayCelebrations(state).catch(()=>unavailableCelebrations(birthdayCalendarDate(new Date().toISOString()))):undefined;return Response.json({ok:true,state:projectState(state,auth.profile),...(celebrations?{celebrations}:{})},{headers:{"cache-control":"no-store"}})}catch{return Response.json({ok:false,error:"Saved Guest Moments are unavailable. Retry without changing the plan."},{status:503,headers:{"cache-control":"no-store"}})}}

async function postHandler(request:Request){const auth=await access();if(auth.response||!auth.user||!auth.profile)return auth.response!;const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Guest Moment action body is required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action),key=text(row.key);if(!key)return Response.json({ok:false,error:"Guest Moment key is required."},{status:400});const canManage=hasPermission(auth.profile,"GUEST_MOMENTS_VIEW");
 try{
  if(action==="OBSERVE"){
   const requestId=text(row.requestId);if(row.requestId!==undefined&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId))return Response.json({ok:false,error:"Invalid observation request ID."},{status:400});
   if(!canManage){const record=(await readGuestMoments()).state[key];if(!record||!barEligible(record))return Response.json({ok:false,error:"Bar may add hospitality observations only for checked-in Guest Moments occurring today or tomorrow."},{status:403});}
   const actual=text(row.actualContext) as GuestMomentActualContext,social=text(row.socialContext) as GuestMomentSocialContext;if(!["ALONE","WITH_GROUP","MEETING_PEOPLE","UNCLEAR"].includes(actual)||!["PRIVATE","OPEN","SOCIAL","UNCLEAR"].includes(social))return Response.json({ok:false,error:"Valid actualContext and socialContext are required."},{status:400});const record=await addGuestMomentObservation({key,...(requestId?{requestId}:{}),sourceFunction:sourceFunction(auth.user.role),actualContext:actual,socialContext:social,note:text(row.note)},auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});
  }
  if(!canManage)return permissionDenied("GUEST_MOMENTS_VIEW");
  if(action==="SAVE_PRE_ARRIVAL_PLAN"){
   if(!hasPermission(auth.profile,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");
   const version=text(row.requestId);
   if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(version))return Response.json({ok:false,error:"A valid draft request ID is required."},{status:400});
   const source=await birthdayPlanningMoment(key,'pre-arrival');
   if(source.birthdayDate!==row.birthdayDate)throw Error('The birthday date changed. Reopen the current plan.');
   const record=await savePreArrivalPlan(source,text(row.plan),text(row.baseVersion),version,auth.user.displayName);
   return Response.json({ok:true,record},{headers:{'cache-control':'no-store'}});
  }
  if(action==="DECIDE"||action==="DECIDE_CELEBRATION"){
   if(action==="DECIDE_CELEBRATION"&&!hasPermission(auth.profile,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");
   const requestId=text(row.requestId);if(requestId&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId))return Response.json({ok:false,error:"A valid save request ID is required."},{status:400});
   const celebrationDate=action==="DECIDE_CELEBRATION"?text(row.celebrationDate):undefined;if(action==="DECIDE_CELEBRATION"&&!celebrationDate)return Response.json({ok:false,error:"Select a celebration date."},{status:400});
   const estimatedSpendMxn=typeof row.estimatedSpendMxn==="number"&&Number.isFinite(row.estimatedSpendMxn)?row.estimatedSpendMxn:NaN;if(!Number.isFinite(estimatedSpendMxn)||estimatedSpendMxn<0)return Response.json({ok:false,error:"estimatedSpendMxn must be a non-negative number."},{status:400});const work=Array.isArray(row.work)?row.work.flatMap(value=>{if(!value||typeof value!=="object"||Array.isArray(value))return[];const item=value as Record<string,unknown>,fn=text(item.function) as GuestMomentFunction,outcome=text(item.outcome),owner=text(item.owner)||fn;if(!["Front Desk","Bar","Activities","Management"].includes(fn)||!outcome)return[];return[{function:fn,owner,outcome} satisfies GuestMomentWork];}):[];const result=await decideGuestMoment({key,celebrationDate,requestId:requestId||undefined,fact:text(row.fact),recommendation:text(row.recommendation),plan:text(row.plan),owner:text(row.owner)||auth.user.displayName,readyBy:text(row.readyBy),estimatedSpendMxn,work},auth.user,auth.profile);return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
  }
  if(action==="COMPLETE"||action==="PREFERS_NO_ATTENTION"||action==="MISSED"){
   const disposition:GuestMomentCompletionDisposition=action==="COMPLETE"?"COMPLETED":action;const actualSpendMxn=typeof row.actualSpendMxn==="number"&&Number.isFinite(row.actualSpendMxn)?row.actualSpendMxn:undefined;const record=await completeGuestMoment({key,disposition,recognitionRecorded:row.recognitionRecorded===true,preference:["WANTS_ATTENTION","NO_ATTENTION","UNKNOWN"].includes(text(row.preference))?text(row.preference) as "WANTS_ATTENTION"|"NO_ATTENTION"|"UNKNOWN":undefined,mandatoryPlanActionsComplete:row.mandatoryPlanActionsComplete===true,actualSpendMxn,guestResponse:text(row.guestResponse)||undefined,reason:text(row.reason)||undefined},auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});
  }
  if(action==="OPT_OUT_PERSONALIZATION"){const record=await optOutGuestMomentRetention(key,auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});}
  return Response.json({ok:false,error:"Unknown Guest Moment action."},{status:400});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest Moment action failed."},{status:409});}
}

export const POST=withHumanAttribution(postHandler);
