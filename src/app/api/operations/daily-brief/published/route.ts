import {frontDeskDailyBrief} from "@/domain/front-desk-daily-brief";
import {withReturningArrivalsBrief,publicReturningArrivalsBrief} from '@/server/returning-arrivals-brief';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {currentBriefProgramming,publishDailyBrief,republishDailyBrief,readPublishedDailyBrief,withCurrentDailyBriefExceptions} from "@/server/published-daily-house-brief";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";
const DATE=/^\d{4}-\d{2}-\d{2}$/;

function mexicoHour(){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
 return Number(parts.find(part=>part.type==="hour")?.value||0);
}

export async function GET(request:Request){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"DAILY_BRIEFING"))return permissionDenied("DAILY_BRIEFING");

 const date=new URL(request.url).searchParams.get("date")||"";
 if(!DATE.test(date))return Response.json({ok:false,error:"A valid operating date is required."},{status:400,headers:{"cache-control":"no-store"}});

 // A client query cannot opt a frontline account into the full management payload.
 const frontDeskView=new URL(request.url).searchParams.get("audience")==="front-desk";
 if(frontDeskView&&!await userHasPermissionResolved(user,"FRONT_DESK_VIEW"))return permissionDenied("FRONT_DESK_VIEW");
 const management=["Owner","General Manager","Operations Manager"].includes(user.role);
 if(frontDeskView||!management){
  let retained=await readPublishedDailyBrief(date);
  if(retained&&date===mexicoOperatingDate())retained=await currentBriefProgramming(retained);
  const canViewGuests=await userHasPermissionResolved(user,"GUEST_VIEW"),guestContext=canViewGuests&&await userHasPermissionResolved(user,"GUEST_MOMENTS_VIEW");
  const projected=retained?frontDeskDailyBrief(retained,guestContext):null;
  if(projected&&canViewGuests)projected.view=withReturningArrivalsBrief(projected.view,retained!.data.guests?.returningArrivalsBaseline);
  return Response.json({ok:true,brief:projected&&retained?.calendarNotice?{...projected,calendarNotice:retained.calendarNotice}:projected,canRepublish:false},{headers:{"cache-control":"no-store"}});
 }
 let brief=await readPublishedDailyBrief(date);
 if(!brief){
  const today=mexicoOperatingDate();
  const canPublish=date<today||(date===today&&mexicoHour()>=7);
  if(canPublish)brief=await publishDailyBrief(date,"SYSTEM · Daily Brief fallback publisher").catch(()=>null);
 }
 if(brief&&date===mexicoOperatingDate())brief=await withCurrentDailyBriefExceptions(brief).catch(()=>brief);
 if(brief&&date===mexicoOperatingDate())brief=await currentBriefProgramming(brief);
 return Response.json({ok:true,brief:brief?publicReturningArrivalsBrief(brief,await userHasPermissionResolved(user,'GUEST_VIEW')):null,canRepublish:user.role==='Owner'&&date===mexicoOperatingDate()&&mexicoHour()>=7},{headers:{"cache-control":"no-store"}});
}

async function postHandler(request:Request){
 const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return json({ok:false,error:'Authentication required.'},401);
 if(user.role!=='Owner'||!await userHasPermissionResolved(user,'DAILY_BRIEFING'))return json({ok:false,error:'Only an authorized Owner can republish the shared Daily Brief.'},403);
 const origin=request.headers.get('origin');
 if(origin&&origin!==new URL(request.url).origin)return json({ok:false,error:'Publication must be requested from House OS.'},403);
 let body:{date?:string;expectedGeneratedAt?:string};
 try{body=await request.json();}catch{return json({ok:false,error:'A valid publication request is required.'},400);}
 if(!body||body.date!==mexicoOperatingDate()||mexicoHour()<7)return json({ok:false,error:'Only today’s published Brief can be regenerated, after 07:00 Mexico City.'},409);
 if(typeof body.expectedGeneratedAt!=='string'||!Number.isFinite(Date.parse(body.expectedGeneratedAt)))return json({ok:false,error:'Refresh the current Brief before republishing.'},400);
 try{
  const brief=await republishDailyBrief(body.date,user.displayName,body.expectedGeneratedAt);
  if(!brief)return json({ok:false,error:'Required current sources could not be established. Today’s Brief was not republished.'},409);
  return json({ok:true,brief:publicReturningArrivalsBrief(brief,await userHasPermissionResolved(user,'GUEST_VIEW')),message:'Today’s Brief was regenerated and republished. The previous edition is retained in Brief record.'});
 }catch(error){return json({ok:false,error:error instanceof Error?error.message:'Today’s Brief was not republished.'},409);}
}

export const POST=withHumanAttribution(postHandler);
