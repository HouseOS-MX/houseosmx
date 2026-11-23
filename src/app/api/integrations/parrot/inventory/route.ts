import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getParrotInventorySnapshot,readParrotSupplyEvents,ParrotSupplyEventsReadError} from "@/server/parrot";
import {barInventoryThresholdMap,evaluateBarInventoryStatus,normalizeBarInventoryStandard} from "@/domain/bar-inventory-standard";
import {APAPACHO_INVENTORY_PROPERTY,inventoryProperty,readBarInventoryStandard} from "@/server/bar-inventory-standard";
import {readBarStockAlarmView} from '@/server/bar-replenishment';

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(request:Request){
  const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const propertyId=new URL(request.url).searchParams.get("propertyId")||inventoryProperty();
  const params=new URL(request.url).searchParams;
  if(params.has('view')){
    const headers={'cache-control':'private, no-store'};
    if(params.get('view')!=='supply-events'||['view','propertyId','startTimestamp','endTimestamp'].some(key=>params.getAll(key).length>1)||[...params.keys()].some(key=>!['view','propertyId','startTimestamp','endTimestamp','supplyId'].includes(key)))return Response.json({ok:false,error:'Invalid explicit movement-read query.'},{status:400,headers});
    const profile=await resolvedAccessProfileForUser(user);if(!profile)return Response.json({ok:false,error:'Bar stock read access is required.'},{status:403,headers});
    try{return Response.json({ok:true,...await readParrotSupplyEvents(profile,propertyId,{startTimestamp:params.get('startTimestamp')||'',endTimestamp:params.get('endTimestamp')||'',supplyIds:params.getAll('supplyId')})},{headers});}
    catch(error){return Response.json({ok:false,error:error instanceof ParrotSupplyEventsReadError?error.message:'Parrot movement read failed; results are unconfirmed.'},{status:error instanceof ParrotSupplyEventsReadError?error.status:502,headers});}
  }
  if(!await userHasPermissionResolved(user,"BAR_STOCK_VIEW",propertyId))return permissionDenied("BAR_STOCK_VIEW");
  if(propertyId!==APAPACHO_INVENTORY_PROPERTY)return Response.json({ok:false,error:"No Parrot inventory source is configured for this property."},{status:404});
  try{
    const [snapshot,document]=await Promise.all([getParrotInventorySnapshot(),readBarInventoryStandard(propertyId)]);
    const minAlarms=await readBarStockAlarmView(snapshot.asOf).catch(()=>({active:[],asOf:null,available:false}));
    const standard=normalizeBarInventoryStandard(document?.state),publishedMap=barInventoryThresholdMap(standard.published);
    const items=snapshot.items.map(item=>{const threshold=publishedMap.get(item.uuid);return{...item,sourceStatus:item.status,houseMinimum:threshold?.minimum??null,houseIdeal:threshold?.ideal??null,status:evaluateBarInventoryStatus(item.currentCountPresentation,threshold)};});
    const thresholdsConfigured=items.filter(item=>item.houseMinimum!==null&&item.houseIdeal!==null).length;
    const physicalBaselineRequired=snapshot.summary.counted<snapshot.summary.supplies||snapshot.summary.negativeStock>0;
    const trust=physicalBaselineRequired?{status:"BASELINE_REQUIRED" as const,message:`${snapshot.summary.supplies-snapshot.summary.counted} supplies have no physical count date and ${snapshot.summary.negativeStock} have negative Parrot stock. Complete the physical baseline before treating inventory as controlled.`}:{status:"CONTROLLED" as const,message:"Physical Parrot stock is baselined. Live low-stock states are evaluated against the published House OS Bar Inventory Standard."};
    return Response.json({...snapshot,propertyId,items,trust,minAlarms,sourceThresholdSummary:{minConfigured:snapshot.summary.minConfigured,idealConfigured:snapshot.summary.idealConfigured},summary:{...snapshot.summary,minConfigured:thresholdsConfigured,idealConfigured:thresholdsConfigured},standard:{publishedVersion:standard.published?.version??null,publishedAt:standard.published?.publishedAt??null,publishedBy:standard.published?.publishedBy??null,thresholdsConfigured,draftVersion:standard.draft?.version??null,thresholds:standard.published?.thresholds??[]}},{headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Parrot inventory unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
