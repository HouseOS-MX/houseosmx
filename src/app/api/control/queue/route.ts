import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getControlQueue,acknowledgeControl} from "@/server/control-engine";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}
export async function GET(){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");try{return Response.json(await getControlQueue(),{headers:{"cache-control":"no-store"}})}catch(error){console.error("Control Queue failed",error);return Response.json({ok:false,error:"Requirement intelligence temporarily unavailable."},{status:503,headers:{"cache-control":"no-store"}})}}
async function postHandler(request:Request){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");try{const body=await request.json() as {controlId?:string;note?:string};return Response.json({ok:true,acknowledgement:await acknowledgeControl(body.controlId||"",user,body.note)},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Could not acknowledge control item."},{status:409})}}

export const POST=withHumanAttribution(postHandler);
