import {createHash,timingSafeEqual} from "node:crypto";
import {runAtlasD2ProviderPreflight} from "@/server/atlas-agent";
import {assertAtlasD2PreflightAllowed} from "@/server/atlas-d2-preflight-guard";
import {atlasD2MutationDelta,readAtlasD2MutationCounts} from "@/server/atlas-d2-mutation-sentinel";

export const maxDuration=300;
const PREFLIGHT_TOKEN_HASH="abf5b54e1f160f5e2df7804dc7831fb7144877345212c072f94646b6edbd270c";

function authorized(request:Request){
  const supplied=request.headers.get("x-houseos-d2-preflight-token")||"",actual=createHash("sha256").update(supplied).digest(),expected=Buffer.from(PREFLIGHT_TOKEN_HASH,"hex");
  return actual.length===expected.length&&timingSafeEqual(actual,expected);
}

export async function POST(request:Request){
  try{
    assertAtlasD2PreflightAllowed();
    if(!authorized(request))return Response.json({ok:false,error:"Preflight authorization is required."},{status:401,headers:{"cache-control":"no-store"}});
    const before=await readAtlasD2MutationCounts(),preflight=await runAtlasD2ProviderPreflight(),after=await readAtlasD2MutationCounts(),delta=atlasD2MutationDelta(before,after),unchanged=Object.values(delta).every(value=>value===0);
    return Response.json({ok:unchanged&&preflight.cases.every(item=>item.result==="PASS"),preflight,mutationSentinel:{before,after,delta,unchanged}},{status:unchanged?200:409,headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"D2 provider preflight failed."},{status:503,headers:{"cache-control":"no-store"}})}
}
