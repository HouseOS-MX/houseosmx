import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser,type StoredUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getEventCommand} from "@/server/event-command";
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {canEditEventDebrief,isAssignedEventLead} from '@/domain/event-debrief-access';
import {saveEventDebrief} from '@/server/event-debrief-save';
import {providerUnavailableResponse} from '@/server/provider-errors';
export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function access():Promise<{response:Response}|{user:StoredUser;profile:AccessProfile}>{
 const user=await actor();if(!user)return{response:Response.json({error:'Authentication required.'},{status:401})} as const;
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{response:Response.json({error:'Property access required.'},{status:403})} as const;
 return{user,profile} as const;
}
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){try{
 const auth=await access();if('response' in auth)return auth.response;
 const {id}=await params,source=await getEventCommand(id);if(!source)return Response.json({error:'Event not found.'},{status:404});
 const {people,...command}=source;
 if(!hasPermission(auth.profile,'OPERATIONS_VIEW')&&!hasPermission(auth.profile,'EVENTS_VIEW')&&!isAssignedEventLead(auth.user,command.event,people))return Response.json({error:'Event access required.'},{status:403});
 return Response.json({ok:true,...command,canEditDebrief:Boolean(command.plan&&canEditEventDebrief(auth.profile,auth.user,command.event,command.plan,people,PROPERTY_ID)),debriefPeople:people.map(({id,name,primaryFunction,active})=>({id,name,primaryFunction,active,functions:[],phone:''}))},{headers:{'cache-control':'no-store'}});
}catch(error){return providerUnavailableResponse(error);}}
async function patchHandler(request:Request,{params}:{params:Promise<{id:string}>}){try{
 const auth=await access();if('response' in auth)return auth.response;
 const {id}=await params;let body:unknown;try{body=await request.json()}catch{return Response.json({error:'Invalid debrief request.'},{status:400})}
 return await saveEventDebrief(id,body,auth.user,auth.profile,PROPERTY_ID);
}catch(error){return providerUnavailableResponse(error);}}

export const PATCH=withHumanAttribution(patchHandler);
