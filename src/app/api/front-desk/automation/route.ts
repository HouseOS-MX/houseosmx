import {withHumanAttribution} from '@/server/human-attribution-context';
import {RequirementCreationTimeError} from "@/domain/requirement-readiness";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {runFrontDeskAutomation} from "@/server/front-desk-automation";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function postHandler(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});try{return Response.json(await runFrontDeskAutomation(),{status:200,headers:{"cache-control":"no-store"}})}catch(error){if(error instanceof RequirementCreationTimeError)return Response.json({ok:false,readiness:"INCOMPLETE",code:error.code,error:error.message,sourceRef:error.sourceRef},{status:409,headers:{"cache-control":"no-store"}});const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;return Response.json({ok:false,error:error instanceof Error?error.message:"Front Desk automation failed."},{status:502,headers:{"cache-control":"no-store"}})}}

export const POST=withHumanAttribution(postHandler);
