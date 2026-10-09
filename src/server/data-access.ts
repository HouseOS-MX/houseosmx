import {cookies} from 'next/headers';
import {sessionUser,type StoredUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,hasPropertyAccess,type Permission,type AccessProfile} from '@/config/access/permissions';

/** Operational data access is separate from provider administration. Call before sources. */
export async function authorizeDataAccess(permissions:readonly Permission[]):Promise<{response:Response}|{user:StoredUser;profile:AccessProfile}>{
 try{
 const jar=await cookies(),user=await sessionUser(jar.get('houseos_session')?.value);
 if(!user)return {response:Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{'cache-control':'no-store'}})} as const;
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'))return {response:Response.json({ok:false,error:'Property access required.'},{status:403,headers:{'cache-control':'no-store'}})} as const;
 if(!permissions.some(p=>hasPermission(profile,p)))return {response:Response.json({ok:false,error:`Permission required: ${permissions.join(' or ')}.`},{status:403,headers:{'cache-control':'no-store'}})} as const;
 return {user,profile} as const;
 }catch{return {response:Response.json({ok:false,error:'Authentication/access storage unavailable; access was not granted.'},{status:503,headers:{'cache-control':'no-store'}})} as const;}
}

/** Retain source failure category/retry guidance with the bounded unavailable status. */
export function unavailableDataResponse(response:Response){return new Response(response.body,{status:503,headers:response.headers});}

// Explicit operational consumers: Front Desk, turnover work, physical rooms and Overview.
export const cloudbedsWorkReadPermissions=['FRONT_DESK_VIEW','HOUSEKEEPING_VIEW','LIVING_HOUSE_VIEW','HOUSE_OVERVIEW_VIEW'] as const;
export const revenueStrategyReadPermissions=['OPERATING_REVENUE_VIEW','MONEY_CONTROL'] as const;
