import {authorizeDataAccess} from '@/server/data-access';
import {loadStaffOverview} from '@/server/staff-overview';
import {STAFF_OVERVIEW_PROPERTY,staffOverviewAccess} from '@/domain/staff-overview';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const identity=(access:Exclude<Awaited<ReturnType<typeof authorizeDataAccess>>,{response:Response}>)=>JSON.stringify([access.user.id,access.user.role,access.profile.permissions==='ALL'?'ALL':[...access.profile.permissions].sort(),access.profile.properties==='ALL'?'ALL':[...access.profile.properties].sort()]);
export async function GET(request:Request){
 const surface=new URL(request.url).searchParams.get('surface')==='house'?'house':'staff',permission=surface==='house'?'HOUSE_OVERVIEW_VIEW':'STAFF_OVERVIEW_VIEW';
 const access=await authorizeDataAccess([permission]);if('response' in access)return access.response;
 const requested=new URL(request.url).searchParams.get('propertyId');
 if((surface==='staff'&&!staffOverviewAccess(access.profile).page)||requested!==null&&requested!==STAFF_OVERVIEW_PROPERTY)return Response.json({ok:false,error:'Apapacho Staff Overview access required.'},{status:403,headers});
 const progressive=request.headers.get('accept')==='application/x-ndjson';
 if(progressive){
  const encoder=new TextEncoder();let closed=false;
  const stream=new ReadableStream<Uint8Array>({
   async start(controller){
    const send=(value:unknown)=>{if(!closed&&!request.signal.aborted)controller.enqueue(encoder.encode(JSON.stringify(value)+'\n'))};
    const verify=async()=>{const fresh=await authorizeDataAccess([permission]);if('response' in fresh)throw Object.assign(new Error('Current authorization could not be verified.'),{status:fresh.response.status});if(identity(access)!==identity(fresh))throw Object.assign(new Error('Authorization changed. Refresh your authenticated profile.'),{status:403})};
    try{const data=await loadStaffOverview(access.profile,access.user,{surface,externalExperience:surface==='house',onCore:async value=>{if(closed||request.signal.aborted)return;await verify();send({type:'sections',value})}});await verify();send({type:'complete',value:data});}
    catch(error){send({type:'error',status:Number((error as {status?:number}).status)||503,error:'Operational sources unavailable or access changed. Retry after checking your session.'})}
    finally{if(!closed){closed=true;controller.close()}}
   },cancel(){closed=true},
  });
  return new Response(stream,{headers:{...headers,'content-type':'application/x-ndjson; charset=utf-8'}});
 }
 try{const data=await loadStaffOverview(access.profile,access.user,{surface}),fresh=await authorizeDataAccess([permission]);
  if('response' in fresh)return fresh.response;
  if(identity(access)!==identity(fresh))return Response.json({ok:false,error:'Authorization changed. Refresh your authenticated profile.'},{status:403,headers});
  return Response.json(data,{headers});
 }catch{return Response.json({ok:false,error:'Operational sources unavailable. No complete Staff Overview could be established.'},{status:503,headers});}
}
