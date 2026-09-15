import {cookies} from "next/headers";
import {countUsers,sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {providerUnavailableResponse} from "@/server/provider-errors";
export const runtime="nodejs";
const COOKIE="houseos_session";
export async function GET(){
  try{const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);const profile=user?await resolvedAccessProfileForUser(user):null;const needsBootstrap=user?false:(await countUsers())===0;return Response.json({authenticated:Boolean(user),user,profile,needsBootstrap},{headers:{"cache-control":"no-store"}});}catch(error){return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");}
}
