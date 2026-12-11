import {authorizeDataAccess} from '@/server/data-access';
import {loadFrontDeskHouseTeam,loadStaffOverview} from '@/server/staff-overview';
import {STAFF_OVERVIEW_PROPERTY,staffOverviewAccess} from '@/domain/staff-overview';
import {measureActionPhase,withOverviewReadTiming} from '@/server/action-timing';
import type {OperationalOverviewSection} from '@/lib/overview-operational-response';
// Keep these saved-data reads near the production database.
export const preferredRegion = 'fra1';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const identity=(access:Exclude<Awaited<ReturnType<typeof authorizeDataAccess>>,{response:Response}>)=>JSON.stringify([access.user.id,access.user.role,access.profile.permissions==='ALL'?'ALL':[...access.profile.permissions].sort(),access.profile.properties==='ALL'?'ALL':[...access.profile.properties].sort()]);
export async function GET(request:Request){
 return withOverviewReadTiming(async timing=>{
 const params=new URL(request.url).searchParams;
 if(params.get('sections')==='house-team'){
  const access=await authorizeDataAccess(['FRONT_DESK_VIEW']);
  if('response' in access)return access.response;
  const allowed=staffOverviewAccess(access.profile,'house');
  if(!allowed.coverage||!allowed.schedule||(params.has('propertyId')&&params.get('propertyId')!==STAFF_OVERVIEW_PROPERTY))return Response.json({ok:false,error:'House roster access required.'},{status:403,headers});
  try{
   const data=await loadFrontDeskHouseTeam(access.profile,access.user);
   const fresh=await authorizeDataAccess(['FRONT_DESK_VIEW']);
   if('response' in fresh)return fresh.response;
   if(identity(fresh)!==identity(access))return Response.json({ok:false,error:'Access changed.'},{status:403,headers});
   return Response.json(data,{headers});
  }catch{return Response.json({ok:false,error:'House roster unavailable.'},{status:503,headers});}
 }
 const surface=new URL(request.url).searchParams.get('surface')==='house'?'house':'staff',permission=surface==='house'?'HOUSE_OVERVIEW_VIEW':'STAFF_OVERVIEW_VIEW';
 const access=await measureActionPhase('overview_auth_initial',()=>authorizeDataAccess([permission]));if('response' in access){timing.finish(access.response.status);return access.response;}
 const requested=new URL(request.url).searchParams.get('propertyId');
 if((surface==='staff'&&!staffOverviewAccess(access.profile).page)||requested!==null&&requested!==STAFF_OVERVIEW_PROPERTY){timing.finish(403);return Response.json({ok:false,error:'Apapacho Staff Overview access required.'},{status:403,headers});}
 const progressive=request.headers.get('accept')==='application/x-ndjson';
 if(progressive){
  const encoder=new TextEncoder();let closed=false,resultStatus=200,stopProgress=()=>{};
  const stream=new ReadableStream<Uint8Array>({
   async start(controller){
    const send=(value:{type:'sections'|'complete'|'error';[key:string]:unknown},encoded?:Uint8Array)=>{if(!closed&&!request.signal.aborted){controller.enqueue(encoded??encoder.encode(JSON.stringify(value)+'\n'));timing.frame(value.type)}};
    const verify=async(final=false)=>{const fresh=await measureActionPhase(final?'overview_auth_final':'overview_auth_frame',()=>authorizeDataAccess([permission]));if('response' in fresh)throw Object.assign(new Error('Current authorization could not be verified.'),{status:fresh.response.status});if(identity(access)!==identity(fresh))throw Object.assign(new Error('Authorization changed. Refresh your authenticated profile.'),{status:403})};
    const earlyCondition=surface==='house'&&params.get('sections')==='condition';
    const compact=surface==='staff'&&new URL(request.url).searchParams.get('sections')==='1';
    const pending=new Map<string,{value:OperationalOverviewSection;encoded:Uint8Array}>(),queued=new Set<string>();
    let loaded=false,timer:ReturnType<typeof setTimeout>|undefined,writes=Promise.resolve();
    let releaseBase!:()=>void;
    const baseReady=new Promise<void>(resolve=>{releaseBase=resolve});
    const yields=new Set<()=>void>();
    const yieldProgress=()=>new Promise<void>(resolve=>{
     const resume=()=>{clearTimeout(tick);yields.delete(resume);resolve()},tick=setTimeout(resume,0);
     yields.add(resume);
    });
    stopProgress=()=>{loaded=true;clearTimeout(timer);pending.clear();releaseBase();for(const resume of yields)resume()};
    const fail=(error:unknown)=>{
     if(closed)return;
     resultStatus=Number((error as {status?:number}).status)||503;
     send({type:'error',status:resultStatus,error:'Operational sources unavailable or access changed. Retry after checking your session.'});
     stopProgress();closed=true;controller.close();
     timing.finish(request.signal.aborted?499:resultStatus,200);
    };
    const emit=(value:unknown,optional=false,encoded?:Uint8Array)=>{
     const next=writes.then(async()=>{
      if(closed||request.signal.aborted||optional&&loaded)return;
      await baseReady;
      // Let an already-completed full read win after queued core authorizations
      // settle, before starting another verification merely for progress.
      if(closed||request.signal.aborted||optional&&loaded)return;
      await yieldProgress();
      if(closed||request.signal.aborted||optional&&loaded)return;
      await verify();
      if(optional&&loaded)return;
      send({type:'sections',value},encoded);
     });
     writes=next;
     // A definite denial must clear protected data now, even while an unrelated
     // already-started source is still pending. Its eventual result stays handled.
     void next.catch(fail);
     return next;
    };
    const enqueue=async(value:OperationalOverviewSection)=>{
     if(loaded||closed||request.signal.aborted||queued.has(value.key)||(earlyCondition?value.key!=='condition':value.key==='condition'))return;
     if(earlyCondition){
      await emit(value);
      return;
     }
     queued.add(value.key);
     const encoded=encoder.encode(JSON.stringify({type:'sections',value})+'\n');
     // Large supporting aggregates wait for the authoritative completed result;
     // never truncate them or duplicate an unbounded payload for an early paint.
     if(encoded.byteLength>4096)return;
     pending.set(value.key,{value,encoded});
     // Coalesce tiny source-completion differences. If the full result is ready
     // first, cancel these optional frames before spending another auth check.
     timer??=setTimeout(()=>{
      timer=undefined;
      for(const {value,encoded} of pending.values())void emit(value,true,encoded).catch(()=>{});
      pending.clear();
     },50);
    };
    try{
     const data=await measureActionPhase('overview_load',()=>loadStaffOverview(access.profile,access.user,{
      surface,externalExperience:surface==='house',externalCategoryOccupancy:surface==='house',
      onCore:async value=>{
       if(closed||request.signal.aborted)return;
       try{await verify();send({type:'sections',value});releaseBase()}
       catch(error){if(compact||earlyCondition)fail(error);throw error}
      },...(compact||earlyCondition?{onSection:enqueue,earlyCondition}:{})
     }));
     stopProgress();
     await writes;
     if(closed||request.signal.aborted)return;
     await verify(true);send({type:'complete',value:data});
    }
    catch(error){fail(error)}
    finally{stopProgress();try{if(!closed){closed=true;controller.close()}}finally{timing.finish(request.signal.aborted?499:resultStatus,200)}}
   },cancel(){closed=true;stopProgress();timing.finish(499,200)},
  });
  return new Response(stream,{headers:{...headers,'content-type':'application/x-ndjson; charset=utf-8',...(process.env.VERCEL_REGION?{'server-timing':'compute;desc="'+process.env.VERCEL_REGION+'"'}:{})}});
 }
 try{const data=await measureActionPhase('overview_load',()=>loadStaffOverview(access.profile,access.user,{surface})),fresh=await measureActionPhase('overview_auth_final',()=>authorizeDataAccess([permission]));
  if('response' in fresh){timing.finish(fresh.response.status);return fresh.response;}
  if(identity(access)!==identity(fresh)){timing.finish(403);return Response.json({ok:false,error:'Authorization changed. Refresh your authenticated profile.'},{status:403,headers});}
  const response=Response.json(data,{headers});timing.finish(200);return response;
 }catch{timing.finish(503);return Response.json({ok:false,error:'Operational sources unavailable. No complete Staff Overview could be established.'},{status:503,headers});}
 });
}
