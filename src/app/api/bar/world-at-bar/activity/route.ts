import {authorizeWorldBar,worldBarResponseError} from '@/server/world-at-bar-access';
import {worldBarActivity} from '@/server/world-at-bar';
import {worldBarWindow} from '@/domain/world-at-bar';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{
 const a=await authorizeWorldBar(request,true),q=new URL(request.url).searchParams,window=worldBarWindow(q.get('date')||'',q.get('start')||'00:00',q.get('end')||'00:00');
 return Response.json({ok:true,...await worldBarActivity(a.propertyId,window)},{headers:{'cache-control':'no-store'}});
}catch(e){return worldBarResponseError(e);}}
