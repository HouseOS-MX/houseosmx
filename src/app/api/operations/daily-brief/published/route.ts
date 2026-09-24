import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {publishDailyBrief,readPublishedDailyBrief,withCurrentDailyBriefExceptions} from "@/server/published-daily-house-brief";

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

 let brief=await readPublishedDailyBrief(date);
 if(!brief){
  const today=mexicoOperatingDate();
  const canPublish=date<today||(date===today&&mexicoHour()>=7);
  if(canPublish)brief=await publishDailyBrief(date,"SYSTEM · Daily Brief fallback publisher").catch(()=>null);
 }
 if(brief&&date===mexicoOperatingDate())brief=await withCurrentDailyBriefExceptions(brief).catch(()=>brief);
 return Response.json({ok:true,brief},{headers:{"cache-control":"no-store"}});
}
