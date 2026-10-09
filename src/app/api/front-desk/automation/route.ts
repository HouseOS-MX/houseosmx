import {withHumanAttribution} from '@/server/human-attribution-context';
import {RequirementCreationTimeError} from "@/domain/requirement-readiness";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {authorizeDataAccess,unavailableDataResponse} from '@/server/data-access';
import {runFrontDeskAutomation} from "@/server/front-desk-automation";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function postHandler(){const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);if('response' in auth)return auth.response;try{return Response.json(await runFrontDeskAutomation(),{status:200,headers:{"cache-control":"no-store"}})}catch(error){if(error instanceof RequirementCreationTimeError)return Response.json({ok:false,readiness:"INCOMPLETE",code:error.code,error:error.message,sourceRef:error.sourceRef},{status:409,headers:{"cache-control":"no-store"}});const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailableDataResponse(unavailable);return Response.json({ok:false,error:"Front Desk automation unavailable."},{status:503,headers:{"cache-control":"no-store"}})}}

export const POST=withHumanAttribution(postHandler);
