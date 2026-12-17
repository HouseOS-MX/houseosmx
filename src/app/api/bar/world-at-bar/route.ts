import {authorizeWorldBar,worldBarResponseError,worldBarSameOrigin} from '@/server/world-at-bar-access';
import {changeWorldBar,readWorldBar,worldBarProperty} from '@/server/world-at-bar';
import {after} from 'next/server';
import {notifyBarDisplay} from '@/server/backend-revision-bus';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
export async function GET(request:Request){try{const a=await authorizeWorldBar(request);return Response.json({ok:true,...await readWorldBar(a.propertyId,a.actor)},{headers});}catch(e){return worldBarResponseError(e);}}
export async function POST(request:Request){try{
 if(!worldBarSameOrigin(request))return Response.json({ok:false,error:'Same-origin game actions are required.'},{status:403,headers});
 const raw=await request.text();if(raw.length>4096)return Response.json({ok:false,error:'Game action is too large.'},{status:413,headers});
 let body:unknown;try{body=JSON.parse(raw);}catch{return Response.json({ok:false,error:'A valid game action is required.'},{status:400,headers});}
 // changeWorldBar verifies the canonical session/property on every CAS attempt.
 const result=await changeWorldBar(worldBarProperty(),body,async()=>{const fresh=await authorizeWorldBar(request);return fresh.actor;});
 // Delivery is optional. A failed TV wake-up can never invalidate a committed tap.
 try{after(()=>notifyBarDisplay(result.revision));}catch{console.warn('bar_tv_fallback_refresh');}
 return Response.json({ok:true,...result},{headers});
}catch(e){return worldBarResponseError(e);}}
