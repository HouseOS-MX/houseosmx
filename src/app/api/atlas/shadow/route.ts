import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {AtlasShadowError,runAtlasShadow} from '@/server/atlas-shadow-service';

export const runtime='nodejs';export const dynamic='force-dynamic';
async function actor(){return sessionUser((await cookies()).get('houseos_session')?.value)}
export async function POST(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:{code:'UNAUTHORIZED',message:'Authentication required.'}},{status:401,headers:{'cache-control':'no-store'}});
 let body:unknown;try{body=await request.json()}catch{return Response.json({ok:false,error:{code:'INVALID_INPUT',message:'A JSON request body is required.'}},{status:400,headers:{'cache-control':'no-store'}})}
 try{return Response.json({ok:true,response:await runAtlasShadow(user,body)},{headers:{'cache-control':'no-store'}})}catch(error){const known=error instanceof AtlasShadowError;return Response.json({ok:false,error:{code:known?error.code:'CONTEXT_UNAVAILABLE',message:error instanceof Error?error.message:'Atlas Live Shadow Mode is unavailable.'}},{status:known?error.status:503,headers:{'cache-control':'no-store'}})}
}
