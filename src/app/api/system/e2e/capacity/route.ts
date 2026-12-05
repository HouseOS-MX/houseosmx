import {legacyCapacityFixture} from "./legacy-fixture";
import {upsertRequirement} from "@/server/binding-store";
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import type {CapacitySignal} from "@/domain/capacity-exception";
import {capacityControlLedgerScope,getCapacityControlView,submitCapacityResolution} from "@/server/capacity-control";
import {capacitySnapshotScope,type CloudbedsCapacitySnapshot} from "@/server/cloudbeds-capacity";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {operatingDateFor} from "@/domain/operating-day";
import {withLiveSourceRefresh} from '@/server/live-source-policy';

export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():"";
// Only this guarded synthetic producer establishes the backing controls. Normal
// page reads remain saved-only; the existing E2E source marker prevents fetches.
const fixtureView=()=>withLiveSourceRefresh('8335835769864192','CLOUDBEDS',()=>getCapacityControlView());
async function saveScope(scope:string,state:unknown,actorName:string){for(let attempt=0;attempt<5;attempt++){const doc=await getSharedDocument(scope),saved=await saveSharedDocument(scope,state,doc?.revision||0,actorName);if(saved.ok)return;}throw new Error(`E2E fixture could not save ${scope}.`);}
function fixture(seed:string){
 const date=operatingDateFor(),nextDate=new Date(Date.parse(`${date}T12:00:00Z`)+86400000).toISOString().slice(0,10),horizonEnd=new Date(Date.parse(`${date}T12:00:00Z`)+365*86400000).toISOString().slice(0,10),roomTypeID=`e2e-capacity-${seed}`,roomTypeName=`E2E Capacity ${seed}`,signal:CapacitySignal={id:`capacity:${date}:ROOM_TYPE:${roomTypeID}`,state:"CONFIRMED_OVERBOOKING",scope:"ROOM_TYPE",date,roomTypeID,roomTypeName,capacity:1,demandUnits:2,maxDemandUnits:2,excessUnits:1,propertyCapacity:4,propertyDemandUnits:2,propertyMaxDemandUnits:2,unknownPhysicalCategoryUnits:0,unknownReservationCategoryUnits:0,pressureRoomTypes:[{roomTypeID,roomTypeName,capacity:1,knownDemand:2}],reservations:[{reservationID:`${seed}-A`,guestName:`Capacity Guest ${seed} A`,checkIn:date,checkOut:nextDate,totalUnits:1,maxUnits:1,scopeUnits:1,unknownCategoryUnits:0,unitCountExact:true},{reservationID:`${seed}-B`,guestName:`Capacity Guest ${seed} B`,checkIn:date,checkOut:nextDate,totalUnits:1,maxUnits:1,scopeUnits:1,unknownCategoryUnits:0,unitCountExact:true}],reason:`Known Cloudbeds demand for ${roomTypeName} is 2 against 1 verified physical unit.`};
 const snapshot=(signals:CapacitySignal[]):CloudbedsCapacitySnapshot=>({ok:true,source:"cloudbeds",freshness:"LIVE",status:"LIVE",property:{id:"8335835769864192",name:"Apapacho Hostal"},date,horizonEnd,asOf:new Date().toISOString(),coverage:{physicalCapacity:4,physicalUnitsWithExactCategory:4,unknownPhysicalCategoryUnits:0,reservations:2,exactUnitCountReservations:2,unknownUnitCountReservations:0,unknownReservationCategoryUnits:0,daysScanned:366},signals,counts:{confirmedOverbookings:signals.filter(row=>row.state==="CONFIRMED_OVERBOOKING").length,capacityRisks:signals.filter(row=>row.state==="CAPACITY_RISK").length,confirmedDates:signals.some(row=>row.state==="CONFIRMED_OVERBOOKING")?1:0,riskDates:signals.some(row=>row.state==="CAPACITY_RISK")?1:0},sourceRule:"E2E isolated canonical capacity fixture",mutationBoundary:"READ ONLY · E2E fixture"});
 return{signal,live:snapshot([signal]),clear:snapshot([])};
}

export async function POST(request:Request){
 if(process.env.HOUSEOS_E2E!=="1")return Response.json({ok:false,error:"Not found."},{status:404});
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT"))return permissionDenied("SYSTEM_CONFIG_EDIT");
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Fixture body required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action),seed=text(row.seed)||String(Date.now()),data=fixture(seed);
 try{
  if(action==="RESET"){await saveScope(capacityControlLedgerScope(),{version:1,records:[]},"SYSTEM · E2E capacity fixture");await saveScope(capacitySnapshotScope(),{version:1,snapshot:data.clear},"SYSTEM · E2E capacity fixture");return Response.json({ok:true});}
  if(action==="SEED_CONFLICT"||action==="SEED_WAITING_OTHER_SUBMITTER"){
   const {record,requirement}=legacyCapacityFixture(data.signal,data.live.asOf);
   await upsertRequirement(requirement);
   await saveScope(capacityControlLedgerScope(),{version:1,records:[record]},"SYSTEM · E2E capacity fixture");
  }
  if(action==="SEED_CONFLICT"){await saveScope(capacitySnapshotScope(),{version:1,snapshot:data.live},"SYSTEM · E2E capacity fixture");const view=await fixtureView();const control=view.controls.find(item=>item.record.signalId===data.signal.id);if(!control)throw new Error("E2E capacity control was not created.");return Response.json({ok:true,signal:data.signal,control:control.record});}
  if(action==="CLEAR_SOURCE"){await saveScope(capacitySnapshotScope(),{version:1,snapshot:data.clear},"SYSTEM · E2E capacity fixture");const view=await fixtureView();return Response.json({ok:true,view});}
  if(action==="SEED_WAITING_OTHER_SUBMITTER"){
   await saveScope(capacitySnapshotScope(),{version:1,snapshot:data.live},"SYSTEM · E2E capacity fixture");let view=await fixtureView();const control=view.controls.find(item=>item.record.signalId===data.signal.id);if(!control)throw new Error("E2E capacity control was not created.");await submitCapacityResolution(control.record.id,[{reservationID:`${seed}-A`,units:1,outcome:"REASSIGNED_WITHIN_PROPERTY",note:"E2E source-owned confirmed reassignment"}],{id:"e2e-other-user",name:"E2E Front Desk"});await saveScope(capacitySnapshotScope(),{version:1,snapshot:data.clear},"SYSTEM · E2E capacity fixture");view=await fixtureView();const waiting=view.controls.find(item=>item.record.id===control.record.id);if(!waiting)throw new Error("E2E waiting capacity control disappeared.");return Response.json({ok:true,signal:data.signal,control:waiting.record});
  }
  return Response.json({ok:false,error:"RESET, SEED_CONFLICT, CLEAR_SOURCE or SEED_WAITING_OTHER_SUBMITTER action is required."},{status:400});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Capacity fixture failed."},{status:409})}
}
