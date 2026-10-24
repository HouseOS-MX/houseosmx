import {cookies} from 'next/headers';
import {sessionUser} from './house-store';
import {resolvedAccessProfileForUser} from './access-control';
import {worldBarAuthority,WorldBarError} from '@/domain/world-at-bar';
import {worldBarProperty} from './world-at-bar';

/** Next may use an internal URL; the browser's Origin must match the served Host. */
export function worldBarSameOrigin(request:Request){
 const origin=request.headers.get('origin');if(!origin)return request.headers.get('sec-fetch-site')!=='cross-site';
 try{const url=new URL(request.url),host=request.headers.get('host')||url.host,forwarded=request.headers.get('x-forwarded-proto'),protocol=forwarded==='https'||forwarded==='http'?forwarded+':':url.protocol;return new URL(origin).origin===`${protocol}//${host}`;}catch{return false;}
}

export async function authorizeWorldBar(request:Request,report=false){
 const propertyId=worldBarProperty(),requested=new URL(request.url).searchParams.get('propertyId');
 if(requested&&requested!==propertyId)throw new WorldBarError('This property is not available in this House OS session.',403);
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);
 if(!user)throw new WorldBarError('Sign in before accessing the shared game.',401);
 const profile=await resolvedAccessProfileForUser(user),authority=profile?worldBarAuthority(profile,propertyId):null;
 if(!authority?.[report?'report':'play'])throw new WorldBarError(report?'Existing Bar management authority is required for operator activity.':'Permission required: BAR_GAME_VIEW for this property.',403);
 return {propertyId,actor:{id:user.id,name:user.displayName}};
}
export function worldBarResponseError(error:unknown){return Response.json({ok:false,error:error instanceof WorldBarError?error.message:'Shared game storage is unavailable. No save is confirmed; retry the same action.'},{status:error instanceof WorldBarError?error.status:503,headers:{'cache-control':'no-store'}});}
