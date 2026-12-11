import {authorizeDataAccess,unavailableDataResponse,cloudbedsWorkReadPermissions} from '@/server/data-access';
import {getCloudbedsOperationsQueue,getCloudbedsOperationsContext} from "@/server/cloudbeds-operations";
import {readTurnoverRoomMap} from '@/server/turnover-room-map';
import {incompleteTurnoverGovernance,turnoverThreeSActivated,degradedTurnoverGovernance} from "@/server/turnover-three-s";
import {listRequirementsBySourceRefs} from '@/server/binding-store';
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope} from '@/domain/cloudbeds-work';
import {readSharedDocumentFields,getSharedDocumentRaw} from '@/server/house-store';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {withCanonicalSourceRequest} from "@/server/canonical-refresh-diagnostics";
import {currentPhysicalBlocks} from '@/server/current-physical-blocks';
import {readOperatingMode} from '@/server/operating-mode';
import {housekeepingQueueView} from '@/domain/housekeeping-queue-view';
// Keep these saved-data reads near the production database.
export const preferredRegion = 'fra1';
export const runtime="nodejs";export const dynamic="force-dynamic";export async function GET(request:Request){return withCanonicalSourceRequest(async()=>{
 const auth=await authorizeDataAccess(cloudbedsWorkReadPermissions);if('response' in auth)return auth.response;
 let component="OPERATIONS_QUEUE";
 try{
  const mapView=new URL(request.url).searchParams.get('view')==='inventory-map';
  const modeRead=readOperatingMode().catch(()=>null);
  // These are independent reads. Start alongside the PMS, then pair only with
  // this request's dated work and current authorized property. No cached holds.
  const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
  const mapAllowed=hasPropertyAccess(auth.profile,propertyId)&&(['HOUSE_MAP_VIEW','LIVING_HOUSE_VIEW','FRONT_DESK_VIEW'] as const).some(p=>hasPermission(auth.profile,p));
  const early=mapView&&mapAllowed?{
   house:readSharedDocumentFields('house',['guestCases','operatingDate','rooms','roomControls'],{overviewProjection:true}),
   tools:readSharedDocumentFields('tools',['maintenanceTickets'])
  }:null;
  if(early)void Promise.allSettled([early.house,early.tools]);
  // Begin the exact dated bed-work read once the canonical PMS snapshot is known.
  // The queue, holds and map must still pass their usual checks before use.
  let datedWork:ReturnType<typeof getSharedDocumentRaw>|undefined;
  const context=mapView?await getCloudbedsOperationsContext(false,(date,id)=>{
   if(early&&id===propertyId){datedWork=getSharedDocumentRaw(cloudbedsWorkScope(date));void datedWork.catch(()=>{});}
  }):null;
  const queue=context?.queue??await getCloudbedsOperationsQueue();
  if(queue.property?.id&&queue.property.id!==propertyId)throw new Error('Saved operational property mismatch.');
  const sources=early&&context?{...early,work:datedWork??getSharedDocumentRaw(cloudbedsWorkScope(queue.date)),requirements:listRequirementsBySourceRefs({propertyId,source:'CLOUDBEDS',sourceRefs:queue.turnover.map(cloudbedsRequirementSourceRef),fresh:true})}:undefined;
  const inspectionFirst=mapView&&request.headers.get('accept')==='application/x-ndjson';
  const loadInventory=()=>mapView&&context&&mapAllowed?readTurnoverRoomMap(context,sources).then(r=>r.inventory).catch(()=>null):Promise.resolve(undefined);
  const inventoryRead=inspectionFirst?undefined:loadInventory();
  const physicalBlocksRead=currentPhysicalBlocks(queue,sources);
  component="TURNOVER_THREE_S";
  let turnoverGovernance;
  try{
   const requirements=await turnoverThreeSActivated()?await(sources?.requirements??listRequirementsBySourceRefs({propertyId,source:'CLOUDBEDS',sourceRefs:queue.turnover.map(cloudbedsRequirementSourceRef),fresh:true})):null;
   turnoverGovernance=requirements?incompleteTurnoverGovernance(queue,requirements):undefined;
  }catch(error){turnoverGovernance=degradedTurnoverGovernance(queue,error);}
  if(turnoverGovernance)console.error(JSON.stringify({event:'turnover_readiness_degraded',component,reason:turnoverGovernance.reason}));
  const [physicalBlocks,mode]=await Promise.all([physicalBlocksRead,modeRead]);
  const guestAccess=hasPermission(auth.profile,'GUEST_VIEW');
  const project=(item:typeof queue.turnover[number])=>{
   if(guestAccess)return item;
   const redact=(text:string)=>[item.guestName,item.nextGuest].reduce<string>((value,name)=>name?.trim()?value.replaceAll(name,'Guest'):value,text);
   return{...item,guestName:'Guest',nextGuest:undefined,lateCheckoutNote:undefined,outcome:redact(item.outcome),evidence:redact(item.evidence)};
  };
  const authorized={...queue,physicalBlocks,prelaunchCalendarAdmission:mode?.prelaunchCalendarAdmission===true,turnover:queue.turnover.map(project),arrivalReadiness:queue.arrivalReadiness.map(project),roomMoveDestinations:guestAccess?queue.roomMoveDestinations:undefined,...(turnoverGovernance?{turnoverGovernance}:{})};
  const headers={"cache-control":"no-store",...(process.env.VERCEL_REGION?{'server-timing':'compute;desc="'+process.env.VERCEL_REGION+'"'}:{})};
  if(inspectionFirst){
   let cancelled=false;
   const encoder=new TextEncoder();
   const stream=new ReadableStream<Uint8Array>({
    async start(controller){
     const send=(frame:unknown)=>{if(!cancelled)controller.enqueue(encoder.encode(JSON.stringify(frame)+'\n'))};
     try{
      send({type:'queue',queue:authorized});
      const inventory=await loadInventory();
      if(cancelled)return;
      const fresh=await authorizeDataAccess(cloudbedsWorkReadPermissions);
      if('response' in fresh){send({type:'error',status:fresh.response.status});return}
      if(auth.user.id!==fresh.user.id||auth.user.role!==fresh.user.role||JSON.stringify(auth.profile)!==JSON.stringify(fresh.profile)){
       send({type:'error',status:403});return;
      }
      send({type:'map',inventoryMap:inventory??null});
     }catch{send({type:'error',status:503})}
     finally{if(!cancelled)controller.close()}
    },
    cancel(){cancelled=true}
   });
   return new Response(stream,{headers:{...headers,'content-type':'application/x-ndjson; charset=utf-8'}});
  }
  const result=mapView?{...authorized,inventoryMap:await inventoryRead}:authorized;
  return Response.json(new URL(request.url).searchParams.get('view')==='housekeeping'?housekeepingQueueView(result):result,{status:200,headers});
 }catch(error){
  // Keep guest data and arbitrary upstream messages out of diagnostic logs.
  console.error(JSON.stringify({event:"housekeeping_source_failed",component,errorClass:error instanceof Error?error.constructor.name:"Unknown",reason:error instanceof Error&&error.message==="Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied."?"INCOMPLETE_GOVERNED_LINKAGE":"REQUEST_FAILED"}));
  return unavailableDataResponse(cloudbedsFailureResponse(error,"Cloudbeds operations queue failed.")!);
 }
})}
