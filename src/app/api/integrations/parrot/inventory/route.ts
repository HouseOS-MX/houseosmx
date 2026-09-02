import {cookies} from "next/headers";
import {getSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getParrotInventorySnapshot} from "@/server/parrot";
import {barInventoryThresholdMap,evaluateBarInventoryStatus,normalizeBarInventoryStandard} from "@/domain/bar-inventory-standard";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const STANDARD_SCOPE="bar-inventory-standard";

export async function GET(){
  const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  if(!await userHasPermissionResolved(user,"BAR_STOCK_VIEW"))return permissionDenied("BAR_STOCK_VIEW");
  try{
    const [snapshot,document]=await Promise.all([getParrotInventorySnapshot(),getSharedDocument(STANDARD_SCOPE)]);
    const standard=normalizeBarInventoryStandard(document?.state),publishedMap=barInventoryThresholdMap(standard.published);
    const items=snapshot.items.map(item=>{const threshold=publishedMap.get(item.uuid);return{...item,sourceStatus:item.status,houseMinimum:threshold?.minimum??null,houseIdeal:threshold?.ideal??null,status:evaluateBarInventoryStatus(item.currentCountPresentation,threshold)};});
    const thresholdsConfigured=items.filter(item=>item.houseMinimum!==null&&item.houseIdeal!==null).length;
    const physicalBaselineRequired=snapshot.summary.counted<snapshot.summary.supplies||snapshot.summary.negativeStock>0;
    const trust=physicalBaselineRequired?{status:"BASELINE_REQUIRED" as const,message:`${snapshot.summary.supplies-snapshot.summary.counted} supplies have no physical count date and ${snapshot.summary.negativeStock} have negative Parrot stock. Complete the physical baseline before treating inventory as controlled.`}:{status:"CONTROLLED" as const,message:"Physical Parrot stock is baselined. Live low-stock states are evaluated against the published House OS Bar Inventory Standard."};
    return Response.json({...snapshot,items,trust,sourceThresholdSummary:{minConfigured:snapshot.summary.minConfigured,idealConfigured:snapshot.summary.idealConfigured},summary:{...snapshot.summary,minConfigured:thresholdsConfigured,idealConfigured:thresholdsConfigured},standard:{publishedVersion:standard.published?.version??null,publishedAt:standard.published?.publishedAt??null,publishedBy:standard.published?.publishedBy??null,thresholdsConfigured,draftVersion:standard.draft?.version??null}},{headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Parrot inventory unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}