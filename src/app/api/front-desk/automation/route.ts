import {authorizeApi} from "@/server/api-authorization";
import {runFrontDeskAutomation} from "@/server/front-desk-automation";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const access=await authorizeApi(["FRONT_DESK_VIEW","RESPONSIBLE_PERSON_SET"]);if(access.response)return access.response;
try{return Response.json(await runFrontDeskAutomation(),{status:200,headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Front Desk automation failed."},{status:502,headers:{"cache-control":"no-store"}})}}
