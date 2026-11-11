import {authorizeDataAccess} from '@/server/data-access';
import {loadStaffOverview} from '@/server/staff-overview';
import {readStaffCoverage} from '@/server/staff-overview-sources';
import {STAFF_OVERVIEW_PROPERTY,staffOverviewAccess} from '@/domain/staff-overview';
import {measureActionPhase,withOverviewReadTiming} from '@/server/action-timing';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const identity=(access:Exclude<Awaited<ReturnType<typeof authorizeDataAccess>>,{response:Response}>)=>JSON.stringify([access.user.id,access.user.role,access.profile.permissions==='ALL'?'ALL':[...access.profile.permissions].sort(),access.profile.properties==='ALL'?'ALL':[...access.profile.properties].sort()]);
export async function GET(request:Request){
 return withOverviewReadTiming(async timing=>{
 const surface=new URL(request.url).searchParams.get('surface')==='house'?'house':'staff',permission=surface==='house'?'HOUSE_OVERVIEW_VIEW':'STAFF_OVERVIEW_VIEW';
 const access=await measureActionPhase('overview_auth_initial',()=>authorizeDataAccess([permission]));if('response' in access){timing.finish(access.response.status);return access.response;}
 const requested=new URL(request.url).searchParams.get('propertyId');
 if((surface==='staff'&&!staffOverviewAccess(access.profile).page)||requested!==null&&requested!==STAFF_OVERVIEW_PROPERTY){timing.finish(403);return Response.json({ok:false,error:'Apapacho Staff Overview access required.'},{status:403,headers});}
 // Front Desk reuses Staff's published operational roster without loading the full Overview.
 if(surface==='staff'&&new URL(request.url).searchParams.get('section')==='coverage'){
  try{const data=await readStaffCoverage(),fresh=await authorizeDataAccess([permission]);
   if('response' in fresh){timing.finish(fresh.response.status);return fresh.response;}
   if(identity(access)!==identity(fresh)){timing.finish(403);return Response.json({ok:false,error:'Authorization changed. Refresh your authenticated profile.'},{status:403,headers});}
   timing.finish(200);return Response.json(data,{headers});
  }catch{timing.finish(503);return Response.json({ok:false,error:'Published coverage unavailable. Retry after checking your session.'},{status:503,headers});}
 }
 const progressive=request.headers.get('accept')==='application/x-ndjson';
 if(progressive){
  const encoder=new TextEncoder();let closed=false,resultStatus=200;
  const stream=new ReadableStream<Uint8Array>({
   async start(controller){
    const send=(value:{type:'sections'|'complete'|'error';[key:string]:unknown})=>{if(!closed&&!request.signal.aborted){controller.enqueue(encoder.encode(JSON.stringify(value)+'\n'));timing.frame(value.type)}};
    const verify=async(final=false)=>{const fresh=await measureActionPhase(final?'overview_auth_final':'overview_auth_frame',()=>authorizeDataAccess([permission]));if('response' in fresh)throw Object.assign(new Error('Current authorization could not be verified.'),{status:fresh.response.status});if(identity(access)!==identity(fresh))throw Object.assign(new Error('Authorization changed. Refresh your authenticated profile.'),{status:403})};
    try{const data=await measureActionPhase('overview_load',()=>loadStaffOverview(access.profile,access.user,{surface,externalExperience:surface==='house',onCore:async value=>{if(closed||request.signal.aborted)return;await verify();send({type:'sections',value})}}));await verify(true);send({type:'complete',value:data});}
    catch(error){resultStatus=Number((error as {status?:number}).status)||503;send({type:'error',status:resultStatus,error:'Operational sources unavailable or access changed. Retry after checking your session.'})}
    finally{try{if(!closed){closed=true;controller.close()}}finally{timing.finish(request.signal.aborted?499:resultStatus,200)}}
   },cancel(){closed=true;timing.finish(499,200)},
  });
  return new Response(stream,{headers:{...headers,'content-type':'application/x-ndjson; charset=utf-8'}});
 }
 try{const data=await measureActionPhase('overview_load',()=>loadStaffOverview(access.profile,access.user,{surface})),fresh=await measureActionPhase('overview_auth_final',()=>authorizeDataAccess([permission]));
  if('response' in fresh){timing.finish(fresh.response.status);return fresh.response;}
  if(identity(access)!==identity(fresh)){timing.finish(403);return Response.json({ok:false,error:'Authorization changed. Refresh your authenticated profile.'},{status:403,headers});}
  const response=Response.json(data,{headers});timing.finish(200);return response;
 }catch{timing.finish(503);return Response.json({ok:false,error:'Operational sources unavailable. No complete Staff Overview could be established.'},{status:503,headers});}
 });
}
