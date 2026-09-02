import {currentAtlasUser,atlasUnauthorized} from "@/server/atlas-auth";
import {setAtlasOpenAIKey} from "@/server/atlas-openai";

export const runtime="nodejs";

export async function POST(request:Request){try{const user=await currentAtlasUser();if(!user)return atlasUnauthorized();const body=await request.json().catch(()=>null) as {apiKey?:string}|null;const apiKey=body?.apiKey?.trim()||"";if(!apiKey)return Response.json({ok:false,error:"OpenAI API key is required."},{status:400});await setAtlasOpenAIKey(apiKey);return Response.json({ok:true,configured:true},{headers:{"cache-control":"no-store"}});}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Atlas setup failed."},{status:400,headers:{"cache-control":"no-store"}})}}
