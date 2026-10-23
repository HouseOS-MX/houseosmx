import {authorizeDataAccess} from '@/server/data-access';
import {hasPermission} from '@/config/access/permissions';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {correctPublishedCalendarOwner,readPublishedCalendarOwner} from '@/server/house-store';
import {CALENDAR_OWNER_PROPERTY,CalendarOwnerError,parseCalendarOwnerRequest} from '@/server/calendar-owner-correction';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
async function access(){
 const result=await authorizeDataAccess(['EVENT_EDIT']);
 if('response' in result)return result;
 if((process.env.CLOUDBEDS_PROPERTY_ID||CALENDAR_OWNER_PROPERTY)!==CALENDAR_OWNER_PROPERTY||!hasPermission(result.profile,'EVENT_EDIT')||!hasPermission(result.profile,'EVENT_PUBLISH'))return{response:reply({ok:false,error:'Apapacho Event edit and publish authority are both required.'},403)};
 return result;
}
function failure(error:unknown){
 if(error instanceof CalendarOwnerError)return reply({ok:false,error:error.message,...(error.outcome?{outcome:error.outcome}:{})},error.status);
 return reply({ok:false,error:'Calendar Owner could not be confirmed. Reload the saved state before trying again.'},503);
}
export async function GET(_:Request,{params}:Context){try{
 const actor=await access();if('response' in actor)return actor.response;
 return reply({ok:true,...await readPublishedCalendarOwner((await params).id)});
}catch(error){return failure(error);}}
async function patch(request:Request,{params}:Context){try{
 const actor=await access();if('response' in actor)return actor.response;
 const {id}=await params;let body:unknown;try{body=await request.json()}catch{throw new CalendarOwnerError('Invalid Calendar Owner correction request.',400)}
 const input=parseCalendarOwnerRequest(body,id);
 return reply({ok:true,confirmed:true,...await correctPublishedCalendarOwner(id,input,actor.user)});
}catch(error){return failure(error);}}
export const PATCH=withHumanAttribution(patch);
