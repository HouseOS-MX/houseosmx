import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import type {GuestMomentActualContext,GuestMomentCompletionDisposition,GuestMomentFunction,GuestMomentRecord,GuestMomentSocialContext,GuestMomentWork} from "@/domain/guest-moments";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {addGuestMomentObservation,completeGuestMoment,decideGuestMoment,optOutGuestMomentRetention,reconcileGuestMomentApprovals} from "@/server/guest-moment-service";
import {readGuestMoments} from "@/server/guest-moment-store";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const accessAllowed=(profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>hasPermission(profile,"GUEST_MOMENTS_VIEW")||hasPermission(profile,"BAR_VIEW");
async function access(){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return{user:null,profile:null,response:Response.json({ok:false,error:"Unauthorized"},{status:401})};const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};if(!accessAllowed(profile))return{user:null,profile:null,response:permissionDenied("GUEST_MOMENTS_VIEW")};return{user,profile,response:null};}
const sourceFunction=(role:string):GuestMomentFunction=>role==="Bar"||role==="Bar Manager"?"Bar":role==="Volunteer"?"Activities":role==="Owner"||role==="General Manager"||role==="Operations Manager"?"Management":"Front Desk";
const barEligible=(record:GuestMomentRecord)=>record.sourceFacts?.status?.trim().toLowerCase()==="checked_in"&&record.sourceFacts.birthdayInDays!==null&&record.sourceFacts.birthdayInDays!==undefined&&record.sourceFacts.birthdayInDays>=0&&record.sourceFacts.birthdayInDays<=1;
const projectState=(state:Record<string,GuestMomentRecord>,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>hasPermission(profile,"GUEST_MOMENTS_VIEW")?state:Object.fromEntries(Object.entries(state).filter(([,record])=>barEligible(record)));

export async function GET(){const auth=await access();if(auth.response||!auth.profile)return auth.response!;let warning:string|undefined,state:Record<string,GuestMomentRecord>;try{state=await reconcileGuestMomentApprovals();}catch(error){warning=error instanceof Error?error.message:"Guest Moment source refresh is unavailable.";state=(await readGuestMoments()).state;}return Response.json({ok:true,state:projectState(state,auth.profile),warning},{headers:{"cache-control":"no-store"}});}

async function postHandler(request:Request){const auth=await access();if(auth.response||!auth.user||!auth.profile)return auth.response!;const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Guest Moment action body is required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action),key=text(row.key);if(!key)return Response.json({ok:false,error:"Guest Moment key is required."},{status:400});const canManage=hasPermission(auth.profile,"GUEST_MOMENTS_VIEW");
 try{
  if(action==="OBSERVE"){
   if(!canManage){const record=(await readGuestMoments()).state[key];if(!record||!barEligible(record))return Response.json({ok:false,error:"Bar may add hospitality observations only for checked-in Guest Moments occurring today or tomorrow."},{status:403});}
   const actual=text(row.actualContext) as GuestMomentActualContext,social=text(row.socialContext) as GuestMomentSocialContext;if(!["ALONE","WITH_GROUP","MEETING_PEOPLE","UNCLEAR"].includes(actual)||!["PRIVATE","OPEN","SOCIAL","UNCLEAR"].includes(social))return Response.json({ok:false,error:"Valid actualContext and socialContext are required."},{status:400});const record=await addGuestMomentObservation({key,sourceFunction:sourceFunction(auth.user.role),actualContext:actual,socialContext:social,note:text(row.note)},auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});
  }
  if(!canManage)return permissionDenied("GUEST_MOMENTS_VIEW");
  if(action==="DECIDE"){
   const estimatedSpendMxn=typeof row.estimatedSpendMxn==="number"&&Number.isFinite(row.estimatedSpendMxn)?row.estimatedSpendMxn:NaN;if(!Number.isFinite(estimatedSpendMxn)||estimatedSpendMxn<0)return Response.json({ok:false,error:"estimatedSpendMxn must be a non-negative number."},{status:400});const work=Array.isArray(row.work)?row.work.flatMap(value=>{if(!value||typeof value!=="object"||Array.isArray(value))return[];const item=value as Record<string,unknown>,fn=text(item.function) as GuestMomentFunction,outcome=text(item.outcome),owner=text(item.owner)||fn;if(!["Front Desk","Bar","Activities","Management"].includes(fn)||!outcome)return[];return[{function:fn,owner,outcome} satisfies GuestMomentWork];}):[];const result=await decideGuestMoment({key,fact:text(row.fact),recommendation:text(row.recommendation),plan:text(row.plan),owner:text(row.owner)||auth.user.displayName,readyBy:text(row.readyBy),estimatedSpendMxn,work},auth.user,auth.profile);return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
  }
  if(action==="COMPLETE"||action==="PREFERS_NO_ATTENTION"||action==="MISSED"){
   const disposition:GuestMomentCompletionDisposition=action==="COMPLETE"?"COMPLETED":action;const actualSpendMxn=typeof row.actualSpendMxn==="number"&&Number.isFinite(row.actualSpendMxn)?row.actualSpendMxn:undefined;const record=await completeGuestMoment({key,disposition,recognitionRecorded:row.recognitionRecorded===true,preference:["WANTS_ATTENTION","NO_ATTENTION","UNKNOWN"].includes(text(row.preference))?text(row.preference) as "WANTS_ATTENTION"|"NO_ATTENTION"|"UNKNOWN":undefined,mandatoryPlanActionsComplete:row.mandatoryPlanActionsComplete===true,actualSpendMxn,guestResponse:text(row.guestResponse)||undefined,reason:text(row.reason)||undefined},auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});
  }
  if(action==="OPT_OUT_PERSONALIZATION"){const record=await optOutGuestMomentRetention(key,auth.user);return Response.json({ok:true,record},{headers:{"cache-control":"no-store"}});}
  return Response.json({ok:false,error:"Unknown Guest Moment action."},{status:400});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Guest Moment action failed."},{status:409});}
}

export const POST=withHumanAttribution(postHandler);
