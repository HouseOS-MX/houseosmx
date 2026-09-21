import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {atlasToolRegistryFor,executeAtlasTool} from '@/server/atlas-tool-layer';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function actor(){return sessionUser((await cookies()).get('houseos_session')?.value)}
export async function GET(){const user=await actor();if(!user)return Response.json({ok:false,error:{code:'UNAUTHORIZED',message:'Authentication required.'}},{status:401});return Response.json({ok:true,tools:await atlasToolRegistryFor(user)},{headers:{'cache-control':'no-store'}});}
export async function POST(request:Request){const user=await actor();if(!user)return Response.json({ok:false,error:{code:'UNAUTHORIZED',message:'Authentication required.'}},{status:401});let body:unknown;try{body=await request.json()}catch{return Response.json({ok:false,error:{code:'INVALID_INPUT',message:'A JSON request body is required.'}},{status:400})}const result=await executeAtlasTool(user,body as {toolName:unknown;input:unknown});const status=result.ok?200:result.error.code==='FORBIDDEN'?403:result.error.code==='CONTEXT_NOT_FOUND'?404:result.error.code==='SOURCE_UNAVAILABLE'?503:400;return Response.json(result,{status,headers:{'cache-control':'no-store'}});}
