import {historicalFlows} from '@/server/cloudbeds-display';
import {operatingDateFor} from '@/domain/operating-day';
import {authorizeDataAccess,unavailableDataResponse} from '@/server/data-access';
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import {loadStaffOverview} from '@/server/staff-overview';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";

// Keep these saved-data reads near the production database.
export const preferredRegion = 'fra1';
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request:Request){
  const auth=await authorizeDataAccess(["FRONT_DESK_VIEW","LIVING_HOUSE_VIEW","HOUSE_OVERVIEW_VIEW","GUEST_CASE_VIEW"]);if('response' in auth)return auth.response;
  const identity=(a:typeof auth)=>JSON.stringify([a.user.id,a.user.role,a.profile.permissions==='ALL'?'ALL':[...a.profile.permissions].sort(),a.profile.properties==='ALL'?'ALL':[...a.profile.properties].sort()]);
  const reauthorize=async()=>{
    const fresh=await authorizeDataAccess(["FRONT_DESK_VIEW","LIVING_HOUSE_VIEW","HOUSE_OVERVIEW_VIEW","GUEST_CASE_VIEW"]);
    if('response' in fresh)return fresh.response;
    if(identity(auth)!==identity(fresh))return Response.json({ok:false,error:'Authorization changed. Refresh your authenticated profile.'},{status:403,headers:{'cache-control':'no-store'}});
  };
  try{
    const wantsCondition=request&&new URL(request.url).searchParams.get('houseCondition')==='1';
    // Start the independent saved controls alongside the single PMS read.
    // Keep the ordinary Today response independent and recheck access at delivery.
    const today=getCanonicalCloudbedsToday();
    const overview=wantsCondition&&hasPropertyAccess(auth.profile,'8335835769864192')&&hasPermission(auth.profile,'HOUSE_STATE_VIEW')&&hasPermission(auth.profile,'STAFF_OVERVIEW_VIEW')
      ?loadStaffOverview(auth.profile,auth.user,{conditionOnly:true,canonicalToday:today}).catch(()=>null):null;
    const result=await today;
    const {mapUseHistory,completedMapUses,lastOccupiedAt,...data}=reconcileCloudbedsTodaySnapshot(result.data);
    let houseCondition;
    if(overview){
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{const view=await Promise.race([overview,new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),8000)})]);
        if(view)houseCondition={condition:view.condition,priorities:view.priorities,verificationDetail:view.context.data?.verificationEvidence?.detail};
      }catch{/* Only the optional condition projection is unavailable; PMS evidence stays independent. */}finally{if(timer)clearTimeout(timer)}
    }
    if(wantsCondition){const denial=await reauthorize();if(denial)return denial;}
    return Response.json({...data,sync:result.sync,...(wantsCondition?{houseCondition:houseCondition??null}:{})},{status:200,headers:{"cache-control":"no-store",...(process.env.VERCEL_REGION?{'server-timing':'compute;desc="'+process.env.VERCEL_REGION+'"'}:{})}});
  }catch(error){
    const failure=unavailableDataResponse(cloudbedsFailureResponse(error,"Cloudbeds snapshot failed.")!);
    if(request&&new URL(request.url).searchParams.has('houseCondition'))return await reauthorize()??failure;
    if(request&&hasPropertyAccess(auth.profile,'8335835769864192')&&hasPermission(auth.profile,'FRONT_DESK_VIEW')){
      const flows=await historicalFlows(operatingDateFor()).catch(()=>undefined);
      if(flows){
        const denial=await reauthorize();
        if(denial)return denial;
        return Response.json({...await failure.json(),historicalFlows:flows},{status:failure.status,headers:failure.headers});
      }
    }
    return failure;
  }
}

