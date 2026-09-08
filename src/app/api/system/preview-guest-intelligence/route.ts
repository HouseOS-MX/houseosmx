import {randomUUID} from "node:crypto";
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {PREVIEW_GUEST_SCOPE,previewGuestFixturesAllowed,readPreviewGuestConfig,type PreviewGuestFixtureConfig} from "@/server/preview-guest-fixtures";
import {publishPreviewDailyBrief,readPreviewPublishedDailyBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

async function user(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value);}
async function saveConfig(config:PreviewGuestFixtureConfig){for(let attempt=0;attempt<3;attempt++){const current=await getSharedDocument(PREVIEW_GUEST_SCOPE);const saved=await saveSharedDocument(PREVIEW_GUEST_SCOPE,config,current?.revision||0,"Owner · PR #65 Preview rehearsal");if(saved.ok)return config;}throw new Error("Preview rehearsal settings changed. Refresh and try again.");}

export async function GET(){
 const actor=await user();if(!actor)return json({ok:false,error:"Authentication required."},401);
 if(!await userHasPermissionResolved(actor,"DAILY_BRIEFING"))return permissionDenied("DAILY_BRIEFING");
 if(!previewGuestFixturesAllowed())return json({ok:false,error:"Synthetic Guest Intelligence is unavailable outside the isolated Preview."},403);
 return json({ok:true,config:await readPreviewGuestConfig(),brief:await readPreviewPublishedDailyBrief(),canConfigure:actor.role==="Owner"});
}

export async function POST(request:Request){
 const actor=await user();if(!actor)return json({ok:false,error:"Authentication required."},401);
 if(actor.role!=="Owner"||!await userHasPermissionResolved(actor,"SYSTEM_CONFIG_EDIT"))return permissionDenied("SYSTEM_CONFIG_EDIT");
 if(!previewGuestFixturesAllowed())return json({ok:false,error:"Synthetic Guest Intelligence is unavailable outside the isolated Preview."},403);
 const body=await request.json().catch(()=>null) as {action?:string}|null;
 if(body?.action==="PUBLISH"){
  try{const brief=await publishPreviewDailyBrief(actor.displayName);return json({ok:Boolean(brief),brief,error:brief?undefined:"Required birthday evaluation failed. No rehearsal Brief was published."},brief?200:409);}catch(error){return json({ok:false,error:error instanceof Error?error.message:"Rehearsal Brief was not published."},409);}
 }
 if(body?.action!=="LODGING_CLEARANCE"&&body?.action!=="TIMESTAMP_VOLUME"&&body?.action!=="FRONTDESK_READY"&&body?.action!=="FRONTDESK_RATE_LIMITED"&&body?.action!=="FRONTDESK_UNAVAILABLE"&&body?.action!=="ENABLE_READY"&&body?.action!=="ENABLE_FAILURE"&&body?.action!=="ENABLE_CLEANING"&&body?.action!=="DISABLE")return json({ok:false,error:"Choose a supported rehearsal action."},400);
 const now=new Date();
 const config:PreviewGuestFixtureConfig={enabled:true,runTag:`PR65-${randomUUID().slice(0,8).toUpperCase()}`,operatingDate:today(),birthdaySource:body.action==="ENABLE_FAILURE"?"FAIL":"READY",startedAt:now.toISOString(),expiresAt:new Date(now.getTime()+4*60*60_000).toISOString()};
 if(body.action==="DISABLE"){const current=await getSharedDocument(PREVIEW_GUEST_SCOPE);const saved=await saveSharedDocument(PREVIEW_GUEST_SCOPE,{...config,enabled:false},current?.revision||0,actor.displayName);return json({ok:saved.ok,config:null},saved.ok?200:409);}
 if(body.action.startsWith("FRONTDESK_"))config.frontDeskSource=body.action.slice("FRONTDESK_".length) as "READY"|"RATE_LIMITED"|"UNAVAILABLE";
 if(body.action==="ENABLE_CLEANING")config.cleaningTurnover=true;
 if(body.action==="TIMESTAMP_VOLUME"){config.timestampVolume=true;config.frontDeskSource="READY";}
 if(body.action==="LODGING_CLEARANCE"){config.lodgingClearance=true;config.frontDeskSource="READY";}
 return json({ok:true,config:await saveConfig(config),brief:null});
}

