import {currentAtlasUser,atlasUnauthorized} from "@/server/atlas-auth";
import {runAtlasD2ProviderPreflight} from "@/server/atlas-agent";
import {assertAtlasD2PreflightAllowed} from "@/server/atlas-d2-preflight-guard";
import {atlasD2MutationDelta,readAtlasD2MutationCounts} from "@/server/atlas-d2-mutation-sentinel";

export const maxDuration=300;

export async function POST(){
  try{
    assertAtlasD2PreflightAllowed();
    const user=await currentAtlasUser();if(!user)return atlasUnauthorized();if(user.role!=="Owner")return Response.json({ok:false,error:"Owner authorization is required."},{status:403,headers:{"cache-control":"no-store"}});
    const before=await readAtlasD2MutationCounts(),preflight=await runAtlasD2ProviderPreflight(),after=await readAtlasD2MutationCounts(),delta=atlasD2MutationDelta(before,after),unchanged=Object.values(delta).every(value=>value===0);
    return Response.json({ok:unchanged&&preflight.cases.every(item=>item.result==="PASS"),preflight,mutationSentinel:{before,after,delta,unchanged}},{status:unchanged?200:409,headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"D2 provider preflight failed."},{status:503,headers:{"cache-control":"no-store"}})}
}

export const GET=POST;
