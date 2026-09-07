import {randomUUID} from "node:crypto";
import {authorizeApi,deployedPropertyId} from "@/server/api-authorization";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";
import {HOTEL_DAY_SCOPE,hotelDayEnvironmentAllowed,hotelDayPhases,readHotelDayConfig,type HotelDayConfig} from "@/server/preview-hotel-day";
import {runMorningCycle} from "@/server/morning-cycle";
import {publishRehearsalBrief,readRehearsalBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
async function access(){
 const auth=await authorizeApi(["SYSTEM_CONFIG_EDIT"]);if(auth.response)return auth;
 if(auth.user.role!=="Owner"||!await hotelDayEnvironmentAllowed())return{...auth,response:json({ok:false,error:"Available only to the Owner in the isolated DEVELOPMENT Preview."},403)};
 return auth;
}
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export async function GET(){const auth=await access();if(auth.response)return auth.response;return json({ok:true,config:await readHotelDayConfig(),brief:await readRehearsalBrief(today())});}
export async function POST(request:Request){
 const auth=await access();if(auth.response)return auth.response;
 const body=await request.json().catch(()=>null);if(!body)return json({ok:false,error:"A rehearsal action is required."},400);
 if(body.action==="PUBLISH_FRESH_BRIEF"){
  if(!await readHotelDayConfig())return json({ok:false,error:"Enable the expiring test source first."},409);
  const brief=await publishRehearsalBrief(today(),auth.user.displayName);
  return json({ok:Boolean(brief),brief,rehearsal:true,error:brief?undefined:"Fresh morning sources are not ready. No rehearsal brief was published."},brief?200:409);
 }
 if(body.action==="PUBLISH_BRIEF"){
  if(!await readHotelDayConfig())return json({ok:false,error:"Enable the expiring test source first."},409);
  const result=await runMorningCycle({actor:auth.user.displayName,note:"Owner requested synthetic hotel-day rehearsal",source:"HOUSE_OS"});return json({...result,rehearsal:true},result.ok?200:409);
 }
 if(body.action!=="DISABLE"&&(body.action!=="SET_PHASE"||!hotelDayPhases.includes(body.phase)))return json({ok:false,error:"Choose a supported test phase."},400);
 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument(HOTEL_DAY_SCOPE),active=await readHotelDayConfig(),mode=await getSharedDocument("operating-mode"),now=new Date();
  if((mode?.state as {mode?:string})?.mode!=="DEVELOPMENT")return json({ok:false,error:"The operating mode changed. Test source remains off."},409);
  const config:HotelDayConfig={enabled:body.action!=="DISABLE",phase:body.phase||active?.phase||"OCCUPIED",runTag:active?.runTag||"HOTEL-"+randomUUID().slice(0,8).toUpperCase(),startedAt:active?.startedAt||now.toISOString(),expiresAt:active?.expiresAt||new Date(now.getTime()+4*60*60_000).toISOString()};
  const saved=await saveSharedDocuments([{scope:"operating-mode",assertOnly:true,expectedRevision:mode!.revision},{scope:HOTEL_DAY_SCOPE,state:config,expectedRevision:current?.revision||0}],auth.user.displayName,[{propertyId:deployedPropertyId(),eventType:config.enabled?"PREVIEW_REHEARSAL_PHASE_CHANGED":"PREVIEW_REHEARSAL_DISABLED",source:"SYNTHETIC_PREVIEW",entityType:"PREVIEW_REHEARSAL",entityId:config.runTag,actor:auth.user.displayName,payload:{...config,actorId:auth.user.id}}]);
  if(saved.ok)return json({ok:true,config:config.enabled?config:null});
 }
 return json({ok:false,error:"Rehearsal settings changed. Refresh before trying again."},409);
}
