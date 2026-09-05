import {authorizeApi} from "@/server/api-authorization";
import {getCloudbedsHistoricalHouseSummary,mexicoCityYesterday} from "@/server/cloudbeds-overview";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const validDate=(value:string|null)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value));

export async function GET(request:Request){
 const access=await authorizeApi(["HOUSE_OVERVIEW_VIEW","CLOUDBEDS_INTEGRATION_VIEW"]);if(access.response)return access.response;

  
  const requestedDate=new URL(request.url).searchParams.get("date");
  if(requestedDate&&!validDate(requestedDate))return Response.json({ok:false,error:"Date must use YYYY-MM-DD."},{status:400,headers:{"cache-control":"no-store"}});
  const date=requestedDate||mexicoCityYesterday();
  try{
    const result=await getCloudbedsHistoricalHouseSummary(date);
    return Response.json(result,{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",date,error:error instanceof Error?error.message:"Cloudbeds historical dashboard failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
