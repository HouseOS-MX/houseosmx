import {cookies} from "next/headers";
import {hasPropertyAccess} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {runMorningCycle} from "@/server/morning-cycle";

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
