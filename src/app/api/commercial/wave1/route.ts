import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {commercialPolicyErrors,type CommercialWave1Policy} from "@/domain/commercial-wave1";
import {getCommercialWave1ReadModel,saveCommercialWave1Policy} from "@/server/commercial-wave1";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";

async function owner(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return{error:Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}})};if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_HEALTH"))return{error:permissionDenied("OWNER_FINANCIAL_HEALTH")};return{user};}

export async function GET(){const auth=await owner();if("error" in auth)return auth.error;try{return Response.json(await getCommercialWave1ReadModel(),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Commercial Wave 1 unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}

async function putHandler(request:Request){const auth=await owner();if("error" in auth)return auth.error;try{const body=await request.json() as {policy?:CommercialWave1Policy;expectedRevision?:number;publish?:boolean};if(!body.policy||body.policy.schemaVersion!==1)return Response.json({ok:false,error:"Valid Wave 1 policy is required."},{status:400});const next={...body.policy,status:body.publish?"PUBLISHED" as const:"DRAFT" as const};const errors=commercialPolicyErrors(next);if(errors.length)return Response.json({ok:false,error:errors.join(" "),errors},{status:400});const saved=await saveCommercialWave1Policy(next,Number.isFinite(body.expectedRevision)?Number(body.expectedRevision):0,auth.user.displayName||auth.user.userCode||"OWNER");if(!saved.ok)return Response.json({ok:false,error:"Wave 1 policy changed while you were editing. Refresh and try again.",current:saved.current},{status:409});return Response.json({ok:true,policy:saved.policy,revision:saved.document.revision},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Could not save Wave 1 policy."},{status:500,headers:{"cache-control":"no-store"}})}}

export const PUT=withHumanAttribution(putHandler);
