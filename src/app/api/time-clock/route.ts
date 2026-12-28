import {clockIn,failure,identity,localPost,unavailable} from '@/server/time-clock';
import {DEVICE} from '@/domain/time-clock';
import {validAccessCode} from '@/domain/user-code-policy';
export const runtime='nodejs';
export async function POST(request:Request){
 try{
  if(!localPost(request))return failure('Invalid request.',403);
  const device=await identity(true);
  if(!device||device.role!==DEVICE)return failure('Sign in as Time Clock.',403);
  const body=await request.json().catch(()=>null);
  if(!validAccessCode(body?.code)||Object.keys(body).length!==1)return failure('Enter your two-digit code.');
  return await clockIn(device,body.code);
 }catch{return unavailable();}
}
