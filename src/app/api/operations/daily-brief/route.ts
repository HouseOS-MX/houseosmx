import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {readDailyBriefSnapshot,saveDailyBriefSnapshot,seedDailyBriefSnapshot,type DailyBriefData} from "@/server/daily-house-brief-snapshot";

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

async function putHandler(request:Request){
 const access=await authorizedUser();if(access.response||!access.user)return access.response!;
 let body:unknown;try{body=await request.json()}catch{return Response.json({ok:false,error:"Invalid JSON body."},{status:400,headers:{"cache-control":"no-store"}})}
 if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Invalid Daily Brief snapshot."},{status:400,headers:{"cache-control":"no-store"}});
 const input=body as {date?:unknown;data?:unknown};
 const date=typeof input.date==="string"?input.date:"";
 if(!DATE.test(date))return Response.json({ok:false,error:"A valid operating date is required."},{status:400,headers:{"cache-control":"no-store"}});
 if(!input.data||typeof input.data!=="object"||Array.isArray(input.data))return Response.json({ok:false,error:"Daily Brief data is required."},{status:400,headers:{"cache-control":"no-store"}});
 const row=input.data as Partial<DailyBriefData>;
 const data:DailyBriefData={today:row.today??null,turnover:row.turnover??null,guests:row.guests??null};
 if(!data.today&&!data.turnover&&!data.guests)return Response.json({ok:false,error:"At least one verified Daily Brief source is required."},{status:400,headers:{"cache-control":"no-store"}});
 try{
  const snapshot=await saveDailyBriefSnapshot(date,data,"SYSTEM · Daily House Brief");
  if(snapshot)return Response.json({ok:true,snapshot},{headers:{"cache-control":"no-store"}});
  return Response.json({ok:false,error:"Daily Brief snapshot changed while refreshing. Try again."},{status:409,headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"Daily Brief could not be saved."},{status:500,headers:{"cache-control":"no-store"}});
 }
}

export const PUT=withHumanAttribution(putHandler);
