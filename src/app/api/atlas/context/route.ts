import {cookies} from 'next/headers';
import {ATLAS_INVESTIGATION_TYPES,type AtlasInvestigationType} from '@/domain/atlas-context';
import {sessionUser} from '@/server/house-store';
import {permissionDenied,userHasPermissionResolved} from '@/server/access-control';
import {getAtlasContext,listAtlasContextEvents} from '@/server/atlas-context-service';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function actor(){return sessionUser((await cookies()).get('houseos_session')?.value)}
export async function GET(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401});
 if(!await userHasPermissionResolved(user,'EVENTS_VIEW')||!await userHasPermissionResolved(user,'PHYSICS_VIEW'))return permissionDenied('PHYSICS_VIEW');
 const url=new URL(request.url),occurrenceId=url.searchParams.get('occurrenceId')?.trim(),type=(url.searchParams.get('type')||'EVENT_SOCIAL_PERFORMANCE') as AtlasInvestigationType;
 if(!ATLAS_INVESTIGATION_TYPES.includes(type))return Response.json({ok:false,error:'Unsupported investigation type.'},{status:400});
 if(!occurrenceId)return Response.json({ok:true,investigationTypes:ATLAS_INVESTIGATION_TYPES,events:await listAtlasContextEvents()},{headers:{'cache-control':'no-store'}});
 const packet=await getAtlasContext(user,{investigationType:type,occurrenceId});if(!packet)return Response.json({ok:false,error:'Canonical event occurrence and EventPlan were not found.'},{status:404});
 return Response.json({ok:true,packet},{headers:{'cache-control':'no-store'}});
}
