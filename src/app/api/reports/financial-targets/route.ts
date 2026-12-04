import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getDailyFinancialFact} from "@/server/financial-history";
import {getAccommodationPerformance} from "@/server/accommodation-performance";
import {defaultFinancialTargetConfig,financialTargetRows,normalizeFinancialTargetConfig,previousYearDate,targetPace} from "@/domain/financial-targets";

export const runtime="nodejs";export const dynamic="force-dynamic";
const COOKIE="houseos_session",SCOPE="financial-targets";
const validDate=(value:string|null)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value));
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}
export async function GET(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"FINANCIAL_HISTORY"))return permissionDenied("FINANCIAL_HISTORY");
 const date=new URL(request.url).searchParams.get("date");if(!validDate(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400});
 const lyDate=previousYearDate(date!);try{
  const [actualResult,lastYearResult,doc,actualAccommodation,lastYearAccommodation]=await Promise.all([getDailyFinancialFact(date!),getDailyFinancialFact(lyDate),getSharedDocument(SCOPE),getAccommodationPerformance(date!),getAccommodationPerformance(lyDate)]);
  const actual={...actualResult.data,accommodation:actualAccommodation},lastYear={...lastYearResult.data,accommodation:lastYearAccommodation};
  const config=normalizeFinancialTargetConfig(doc?.state??defaultFinancialTargetConfig);
  return Response.json({ok:true,date,lastYearDate:lyDate,actual,lastYear,config,rows:financialTargetRows(actual,lastYear,config),pace:targetPace(config,date!),revision:doc?.revision||0},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Financial target comparison failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
async function putHandler(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_HEALTH"))return permissionDenied("OWNER_FINANCIAL_HEALTH");
 const body=await request.json().catch(()=>null) as {config?:unknown;expectedRevision?:number}|null;if(!body?.config)return Response.json({ok:false,error:"config is required."},{status:400});
 const config=normalizeFinancialTargetConfig(body.config);
 for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument(SCOPE);
 if(doc&&JSON.stringify(normalizeFinancialTargetConfig(doc.state))===JSON.stringify(config))return Response.json({ok:true,config,revision:doc.revision});
 if(body.expectedRevision!==undefined&&body.expectedRevision!==(doc?.revision||0))return Response.json({ok:false,error:"The target policy changed. Review the saved policy before applying these edits."},{status:409});
 const saved=await saveSharedDocument(SCOPE,config,doc?.revision||0,user.displayName);if(saved.ok)return Response.json({ok:true,config,revision:saved.document.revision},{headers:{"cache-control":"no-store"}})}
 return Response.json({ok:false,error:"Financial targets changed on another device. Try again."},{status:409});
}

export const PUT=withHumanAttribution(putHandler);
