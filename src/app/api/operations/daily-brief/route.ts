import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {readDailyBriefSnapshot,seedDailyBriefSnapshot} from "@/server/daily-house-brief-snapshot";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";
const DATE=/^\d{4}-\d{2}-\d{2}$/;

async function authorizedUser(){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return{user:null,response:Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}})};
 if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return{user:null,response:permissionDenied("GUEST_VIEW")};
 return{user,response:null};
}

export async function GET(request:Request){
 const access=await authorizedUser();if(access.response)return access.response;
 const date=new URL(request.url).searchParams.get("date")||"";
 if(!DATE.test(date))return Response.json({ok:false,error:"A valid operating date is required."},{status:400,headers:{"cache-control":"no-store"}});
 let snapshot=await readDailyBriefSnapshot(date);
 if(!snapshot)snapshot=await seedDailyBriefSnapshot(date,"SYSTEM · Daily House Brief fast seed").catch(()=>null);
 return Response.json({ok:true,snapshot},{headers:{"cache-control":"no-store"}});
}

/** Snapshots are produced only by the server from canonical source observations. */
export async function PUT(_request:Request){
 const access=await authorizedUser();if(access.response)return access.response;
 return Response.json({ok:false,error:"Daily Brief snapshots are server-owned. Client-supplied source data cannot be published as operational truth."},{status:409,headers:{"cache-control":"no-store"}});
}
