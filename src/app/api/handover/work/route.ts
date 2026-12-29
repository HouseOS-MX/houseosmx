import {gzipSync} from 'node:zlib';
import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {workService} from '@/server/handover-board';
import {WorkError} from '@/server/handover-followups';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
async function serve(request:Request,write=false){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return json({error:'Sign in again.'},401);
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile)return json({error:'Handover access required.'},403);
  const params=new URL(request.url).searchParams;
  if([...params.keys()].some(key=>key!=='day')||params.getAll('day').length>1||params.get('day')==='')return json({error:'Invalid day.'},400);
  const day=params.get('day');
  if(!write){
   const data=await workService(user,profile,day);
   // Years of recurring checklists can exceed the serverless response limit.
   // Stream large bodies and compress them when the client supports it.
   if(data.board&&data.board.rows.length>400){
    const raw=JSON.stringify(data);
    const compress=/(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers.get('accept-encoding')||'');
    const bytes=compress?gzipSync(raw,{level:3}):new TextEncoder().encode(raw);
    const headers=new Headers({'Cache-Control':'private, no-store',Vary:'Cookie, Accept-Encoding','Content-Type':'application/json; charset=utf-8'});
    if(compress)headers.set('Content-Encoding','gzip');
    return new Response(new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),{headers});
   }
   return json(data);
  }
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')||
    request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Use the Handover form.'},400);
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.action!=='string')return json({error:'Invalid action.'},400);
  return json(await workService(user,profile,day,body));
 }catch(e){
  if(e instanceof WorkError)return json({error:e.message},e.code);
  return json({error:write?'Save unconfirmed. Refresh and check before retrying.':'Work unavailable. Refresh to check pending items.'},503);
 }
}
export function GET(request:Request){return serve(request)}
export function POST(request:Request){return serve(request,true)}
