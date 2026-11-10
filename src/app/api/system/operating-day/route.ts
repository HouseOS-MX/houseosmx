import {cookies} from "next/headers";
import {hasPropertyAccess} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser,readSharedDocumentFields} from "@/server/house-store";
import {runMorningCycle} from "@/server/morning-cycle";
import {operatingDateFor} from '@/domain/operating-day';
import {readPublishedDailyBrief} from '@/server/published-daily-house-brief';

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

async function authorizedUser(){
 const store=await cookies();
 const user=await sessionUser(store.get("houseos_session")?.value);
 if(!user)return null;
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return null;
 return user;
}

/** Opening a session observes scheduled work; it never starts the morning cycle. */
export async function GET(){
 if(!await authorizedUser())return Response.json({error:'Unauthorized'},{status:401});
 try{
  const operatingDate=operatingDateFor(),[house,brief]=await Promise.all([readSharedDocumentFields('house',['operatingDate']),readPublishedDailyBrief(operatingDate)]);
  const confirmed=(house?.state as {operatingDate?:string}|undefined)?.operatingDate===operatingDate;
  return Response.json({ok:confirmed,operatingDate,operatingDateConfirmed:confirmed,briefPublished:Boolean(brief),publishedAt:brief?.generatedAt??null},{status:confirmed?200:503,headers:{'cache-control':'no-store'}});
 }catch{return Response.json({ok:false,briefPublished:false,error:'Saved operating day is unavailable.'},{status:503,headers:{'cache-control':'no-store'}});}
}

/** Browser fallback only. The primary morning cycle is server-scheduled. */
export async function POST(){
 const user=await authorizedUser();
 if(!user)return Response.json({error:"Unauthorized"},{status:401});
 try{
  const result=await runMorningCycle({actor:"House OS",source:"HOUSE_OS",note:`Morning-cycle fallback triggered while ${user.displayName} had House OS open.`});
  return Response.json(result,{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,briefPublished:false,error:error instanceof Error?error.message:"Morning cycle failed."},{status:409,headers:{"cache-control":"no-store"}});
 }
}
