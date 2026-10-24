import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {permissionDenied,userHasPermissionResolved} from '@/server/access-control';

/** Uses the normal authenticated, property-scoped effective assignment. */
export async function drinkCounterAccessDenial(){
 const store=await cookies(),user=await sessionUser(store.get('houseos_session')?.value);
 if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{'cache-control':'no-store'}});
 if(!await userHasPermissionResolved(user,'BAR_GAME_VIEW'))return permissionDenied('BAR_GAME_VIEW');
 return null;
}
