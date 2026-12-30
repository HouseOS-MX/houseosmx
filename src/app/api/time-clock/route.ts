import {recordPunch,failure,identity,localPost,unavailable} from '@/server/time-clock';
import {DEVICE} from '@/domain/time-clock';
import {validAccessCode} from '@/domain/user-code-policy';
export const runtime='nodejs';
export async function POST(request:Request){
 try{
  if(!localPost(request))return failure('Invalid request.',403);
  const device=await identity(true);
  if(!device||device.role!==DEVICE)return failure('Sign in as Time Clock.',403);
  const body=await request.json().catch(()=>null);
  if(!validAccessCode(body?.code))return failure('Enter your two-digit code.');
  // A kiosk can stay signed in across releases. Its old keypad assumes an arrival-only action.
  if(body.mode===undefined&&Object.keys(body).length===1)return failure('Time Clock has changed. Refresh this page, then enter your code again.',409);
  if(body.mode!=='punch'||typeof body.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)
   ||(body.direction!==undefined&&body.direction!=='in'&&body.direction!=='out')
   ||Object.keys(body).some(k=>!['code','mode','requestId','direction'].includes(k)))return failure('Invalid punch. Refresh Time Clock.');
  return await recordPunch(device,body.code,body.requestId,body.direction);
 }catch{return unavailable();}
}
