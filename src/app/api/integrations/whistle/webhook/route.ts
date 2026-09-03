import {timingSafeEqual} from "node:crypto";
import {ingestGuestSignal,normalizeWhistlePayload} from "@/server/guest-signals";
export const runtime="nodejs";export const dynamic="force-dynamic";
const safeEqual=(left:string,right:string)=>{const a=Buffer.from(left),b=Buffer.from(right);return a.length===b.length&&timingSafeEqual(a,b);};
export async function POST(request:Request){
 const secret=(process.env.WHISTLE_WEBHOOK_SECRET||"").trim();if(!secret)return Response.json({ok:false,error:"Whistle is not connected. Configure WHISTLE_WEBHOOK_SECRET after the Whistle integration details are approved."},{status:503});
 const supplied=(request.headers.get("x-whistle-webhook-secret")||request.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"").trim();if(!supplied||!safeEqual(supplied,secret))return Response.json({ok:false,error:"Invalid Whistle webhook credential."},{status:401});
 try{const payload=await request.json();const signal=normalizeWhistlePayload(payload);const result=await ingestGuestSignal(signal);return Response.json({ok:true,duplicate:result.duplicate,signalId:result.signal.id},{status:result.duplicate?200:202,headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Whistle payload could not be normalized."},{status:400,headers:{"cache-control":"no-store"}})}
}
