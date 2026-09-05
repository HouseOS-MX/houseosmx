import {processApprovalTimeouts} from "@/server/approval-timeouts";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const EXPECTED_SCHEDULE="*/5 * * * *";

export async function GET(request:Request){
  if(request.headers.get("x-vercel-cron-schedule")!==EXPECTED_SCHEDULE)return new Response(null,{status:404});
  try{
    const result=await processApprovalTimeouts();
    return Response.json(result,{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,error:error instanceof Error?error.message:"Approval timeout processing failed."},{status:500,headers:{"cache-control":"no-store"}});
  }
}
