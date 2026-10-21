import {applyWhatsappStatusUpdates} from "@/server/management-alert-store";
import {verifyWhatsappSignature,verifyWhatsappWebhookChallenge,whatsappStatusUpdates} from "@/server/whatsapp-cloud";

export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){const challenge=verifyWhatsappWebhookChallenge(new URL(request.url));return challenge===null?new Response(null,{status:403}):new Response(challenge,{status:200,headers:{"content-type":"text/plain","cache-control":"no-store"}})}
export async function POST(request:Request){const raw=await request.text();if(!verifyWhatsappSignature(raw,request.headers.get("x-hub-signature-256")))return Response.json({ok:false,error:"Invalid webhook signature."},{status:401,headers:{"cache-control":"no-store"}});let payload:unknown;try{payload=JSON.parse(raw)}catch{return Response.json({ok:false,error:"Invalid JSON."},{status:400})}const result=await applyWhatsappStatusUpdates(whatsappStatusUpdates(payload));return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}})}
