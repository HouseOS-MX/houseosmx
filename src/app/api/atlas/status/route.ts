import {currentAtlasUser,atlasUnauthorized} from "@/server/atlas-auth";
import {atlasProviderConfigured} from "@/server/atlas-openai";

export const runtime="nodejs";

export async function GET(){try{const user=await currentAtlasUser();if(!user)return atlasUnauthorized();return Response.json({ok:true,enabled:true,providerConfigured:await atlasProviderConfigured(),user:{displayName:user.displayName,role:user.role}},{headers:{"cache-control":"no-store"}});}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Atlas status unavailable."},{status:503,headers:{"cache-control":"no-store"}})}}
