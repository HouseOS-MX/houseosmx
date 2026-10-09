import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPropertyAccess} from "@/config/access/permissions";
import {isOperatingMode} from "@/domain/operating-mode";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {changeOperatingMode,readOperatingMode} from "@/server/operating-mode";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

async function actor(){
  const store=await cookies();
  const user=await sessionUser(store.get("houseos_session")?.value);
  if(!user)return{user:null,response:Response.json({ok:false,error:"Authentication required."},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};
  return{user,response:null};
}

export async function GET(){
  const access=await actor();
  if(access.response)return access.response;
  return Response.json({ok:true,...await readOperatingMode()},{headers:{"cache-control":"no-store"}});
}

async function putHandler(request:Request){
  const access=await actor();
  if(access.response||!access.user)return access.response!;
  if(!await userHasPermissionResolved(access.user,"SYSTEM_CONFIG_EDIT",PROPERTY_ID))return permissionDenied("SYSTEM_CONFIG_EDIT");
  const body=await request.json() as {mode?:unknown;reason?:unknown;expectedRevision?:unknown};
  if(!isOperatingMode(body.mode))return Response.json({ok:false,error:"mode must be DEVELOPMENT, PILOT, or LIVE."},{status:400});
  if(typeof body.reason!=="string"||!body.reason.trim())return Response.json({ok:false,error:"A reason is required to change operating mode."},{status:400});
  if(typeof body.expectedRevision!=="number")return Response.json({ok:false,error:"expectedRevision is required."},{status:400});
  const result=await changeOperatingMode({mode:body.mode,reason:body.reason,expectedRevision:body.expectedRevision,actor:access.user.displayName});
  if(!result.ok)return Response.json({ok:false,error:"Operating mode changed on another session.",current:result.current},{status:409,headers:{"cache-control":"no-store"}});
  return Response.json({ok:true,...result.document,auditWarning:result.auditWarning},{headers:{"cache-control":"no-store"}});
}

export const PUT=withHumanAttribution(putHandler);
