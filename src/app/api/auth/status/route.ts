import {sessionScope} from '@/server/session-scope';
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
    try{
      const store=await measureActionPhase('auth_cookies',()=>cookies());
      const token=store.get(COOKIE)?.value;
      const user=await sessionUser(token,true);
      const profile=user&&user.role!=="Time Clock"?await resolvedAccessProfileForUser(user):null;
      const needsBootstrap=user?false:(await measureActionPhase('auth_bootstrap',()=>countUsers()))===0;
      const headers=new Headers({"cache-control":"no-store"});
      if(user&&user.role!=="Time Clock"&&token)headers.set("X-HouseOS-Idle-Scope",sessionScope(token));
      const owner=ownerSettings();
      // Only this identity signs in by email. Other Owners can use the staff keypad.
      const emailAccess=owner?{emailLogin:true,emailRecovery:mailReady(),...(user?.id===owner.id?{loginMethod:'email'}:{})}:{};
      return Response.json({...emailAccess,authenticated:Boolean(user),user,profile,needsBootstrap},{headers});
    }catch(error){return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");}
  });
}
