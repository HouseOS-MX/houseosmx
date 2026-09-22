import {cookies} from "next/headers";
import {barIntervention20Input} from "@/domain/operational-communications";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {dispatchOperationalMessage} from "@/server/operational-communication-service";
import {FakeOperationalMessageTransport} from "@/server/operational-message-transport";
export const runtime="nodejs";export const dynamic="force-dynamic";const headers={"cache-control":"no-store"};
function allowed(){return process.env.VERCEL_ENV==="preview"&&process.env.HOUSEOS_PREVIEW_ISOLATED==="true"&&process.env.HOUSEOS_PREVIEW_SUPABASE_REF==="ibpervapzxpkpxhuownv"}
export async function POST(){if(!allowed())return Response.json({ok:false,error:"Isolated communication acceptance is disabled."},{status:404,headers});const user=await sessionUser((await cookies()).get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers});if(!await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT"))return permissionDenied("SYSTEM_CONFIG_EDIT");const input=barIntervention20Input(new Date().toISOString(),process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"),result=await dispatchOperationalMessage({...input,authorityBasis:{kind:"ISOLATED_TEST_FIXTURE",reference:"BAR_INTERVENTION_20",authorizedBy:user.displayName},createdBy:user.displayName},{transport:new FakeOperationalMessageTransport(),messagingEnabled:true});return Response.json({ok:true,...result},{status:result.deduplicated?200:201,headers});}
