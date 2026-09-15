import {recordCloudbedsCheckedInEvent,verifyCloudbedsCheckinWebhookToken} from "@/server/cloudbeds-checkin-audit";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request:Request){
 const token=new URL(request.url).searchParams.get("token");
 if(!verifyCloudbedsCheckinWebhookToken(token))return Response.json({ok:false,error:"Unauthorized webhook."},{status:401,headers:{"cache-control":"no-store"}});
 try{
  const payload=await request.json() as unknown;
  const recorded=await recordCloudbedsCheckedInEvent(payload);
  return Response.json({ok:true,recorded},{status:200,headers:{"cache-control":"no-store"}});
 }catch(error){
  console.error(JSON.stringify({
   level:"error",
   message:"Cloudbeds check-in audit webhook failed.",
   route:"/api/integrations/cloudbeds/checkin-audit/webhook",
   requestId:request.headers.get("x-vercel-id"),
   error:error instanceof Error?error.message:"Unknown Cloudbeds webhook failure.",
  }));
  return Response.json({ok:false,error:error instanceof Error?error.message:"Cloudbeds webhook failed."},{status:500,headers:{"cache-control":"no-store"}});
 }
}
