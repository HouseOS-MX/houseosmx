import {cookies} from 'next/headers';
import {screeningRights} from '@/domain/guest-screening';
import {sessionUser,authenticateUser,authenticateOwnerEmail} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {loginSource} from '@/server/login-protection';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {decideScreening,screeningFeed,screeningBoard} from '@/server/guest-screening';
import {ScreeningError,requireCheck} from '@/server/guest-screening-rules';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store, max-age=0',vary:'Cookie','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'};
const json=(data:object,status=200)=>Response.json(data,{headers,status});
async function handle(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  requireCheck(user,'Sign in to House OS.',401);
  const rights=screeningRights(user,await resolvedAccessProfileForUser(user));
  requireCheck(rights.verify,'Guest verification access required.',403);
  const url=new URL(request.url),actor={...user,manage:rights.manage};
  if(request.method==='GET'){
   if(url.searchParams.get('feed')==='1')return json(await screeningFeed(actor.manage));
   return json(await screeningBoard(actor,url.searchParams.get('case')||undefined));
  }
  // A proxied Next request can have an internal URL. Compare the browser's
  // origin with the host it actually reached, including its nonstandard port.
  const host=request.headers.get('host')||url.host,scheme=request.headers.get('x-forwarded-proto');
  const protocol=process.env.VERCEL_ENV==='production'?'https:':scheme==='https'||scheme==='http'?scheme+':':url.protocol;
  requireCheck(request.headers.get('origin')===protocol+'//'+host&&request.headers.get('sec-fetch-site')!=='cross-site','Open the verification page in House OS.',403);
  requireCheck(request.headers.get('content-type')?.split(';')[0]==='application/json'&&Number(request.headers.get('content-length'))<=2_810_000,'Check the file size and format.');
  const input=await request.json().catch(()=>null);
  requireCheck(input&&typeof input==='object'&&!Array.isArray(input)&&typeof input.action==='string','Invalid request.');
  if(input.action==='view'){
   const source=loginSource(request.headers);
   const verified=user.role==='Owner'&&typeof input.email==='string'&&input.email&&typeof input.password==='string'
    ?await authenticateOwnerEmail(input.email,input.password,source)
    :await authenticateUser(user.userCode,typeof input.pin==='string'?input.pin:'',source);
   requireCheck(verified?.id===user.id,'Personal verification failed. Check your credentials or wait before retrying.',403);
  }
  const result=await decideScreening(actor,input);
  if(result instanceof Uint8Array)return new Response(result,{headers:{...headers,'content-type':'image/webp','content-disposition':'inline','content-security-policy':"default-src 'none'; sandbox"}});
  return json(result);
 }catch(error){
  if(error instanceof ScreeningError)return json({ok:false,error:error.message},error.status);
  return json({ok:false,error:'Guest verification unavailable. Keep holds in place, contact the duty manager and refresh before retrying.'},503);
 }
}
export const GET=handle;
export const POST=withHumanAttribution(handle);
