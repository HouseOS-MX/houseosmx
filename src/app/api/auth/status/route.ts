import {ownerSettings,mailReady} from '@/server/owner-email';
import {cookies} from "next/headers";
import {countUsers,sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {providerUnavailableResponse} from "@/server/provider-errors";
import {measureActionPhase,withAuthReadTiming} from "@/server/action-timing";
export const runtime="nodejs";
const COOKIE="houseos_session";
export async function GET(){
  return withAuthReadTiming(async()=>{
    try{const store=await measureActionPhase('auth_cookies',()=>cookies());const user=await sessionUser(store.get(COOKIE)?.value,true);const profile=user&&user.role!=="Time Clock"?await resolvedAccessProfileForUser(user):null;const needsBootstrap=user?false:(await measureActionPhase('auth_bootstrap',()=>countUsers()))===0;return Response.json({...(ownerSettings()?{emailLogin:true,emailRecovery:mailReady()}:{}),authenticated:Boolean(user),user,profile,needsBootstrap},{headers:{"cache-control":"no-store"}});}catch(error){return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");}
  });
}
