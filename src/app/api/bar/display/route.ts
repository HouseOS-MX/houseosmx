import {cookies} from 'next/headers';
import {worldBarResponseError,worldBarSameOrigin,authorizeWorldBar} from '@/server/world-at-bar-access';
import {displayAllowed,manageDisplay,exchangeDisplay,cookieName,sessionSeconds} from '@/server/bar-display';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'cache-control':'private, no-store'};
export async function POST(request:Request){
 try{
  if(!worldBarSameOrigin(request)||!request.headers.get('content-type')?.startsWith('application/json'))return new Response(null,{status:403});
  const raw=await request.text();
  if(raw.length>256)return new Response(null,{status:400});
  const body=JSON.parse(raw);
  if(body.action==='pair'){
   const token=await exchangeDisplay(typeof body.code==='string'?body.code:'');
   (await cookies()).set(cookieName,token,{httpOnly:true,secure:process.env.VERCEL==='1'||new URL(request.url).protocol==='https:',sameSite:'strict',path:'/api/bar/display',maxAge:sessionSeconds});
   return Response.json({ok:true},{headers});
  }
  const {actor}=await authorizeWorldBar(request);
  return Response.json({ok:true,...await manageDisplay(body.action,actor.name)},{headers});
 }catch(error){return worldBarResponseError(error);}
}

export async function GET(){
 const allowed=await displayAllowed((await cookies()).get(cookieName)?.value||'');
 return new Response(null,{status:allowed?204:401,headers});
}
