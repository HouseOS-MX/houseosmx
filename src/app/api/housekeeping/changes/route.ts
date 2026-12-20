import {authorizeDataAccess} from '@/server/data-access';
import {watchHousekeeping} from '@/server/housekeeping-changes';
import {AsyncResource} from 'node:async_hooks';
import {canReadHousekeepingWork} from '@/server/housekeeping-read-access';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=60;
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export async function GET(request:Request){
 const auth=await authorizeDataAccess(['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW']);if('response' in auth)return auth.response;
 // A shared observer runs in its first subscriber's async context. Each
 // reauthorization must retain this request's own cookie/session context.
 const url=new URL(request.url),date=url.searchParams.get('date'),requestedProperty=url.searchParams.get('propertyId');
 if(requestedProperty&&requestedProperty!==property)return new Response(null,{status:403});
 if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({error:'A dated Housekeeping scope is required.'},{status:400});
 if(!await canReadHousekeepingWork(auth.profile,date))return Response.json({error:'Current verification work is unavailable or not authorized.'},{status:403});
 const authorizeSubscriber=AsyncResource.bind(async()=>{const fresh=await authorizeDataAccess(['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW']);if('response'in fresh)return fresh;return await canReadHousekeepingWork(fresh.profile,date)?fresh:{response:new Response(null,{status:403})};});
 const identity=(a:typeof auth)=>JSON.stringify([a.user.id,a.user.role,a.profile.permissions,a.profile.properties]);
 let stop=()=>{},heartbeat:ReturnType<typeof setInterval>,deadline:ReturnType<typeof setTimeout>,closed=false;
 const stream=new ReadableStream<Uint8Array>({
  start(controller){
    // Reset the normal network backoff on each new connection. Only a
    // healthy stream reaching its scheduled rotation gets a short retry.
    let healthy=false,first=true;
    const send=(event:string,value:unknown)=>{
     if(closed)return;
     if(event==='connected')healthy=true;
     if(['recovering','unavailable','restricted'].includes(event))healthy=false;
     controller.enqueue(new TextEncoder().encode(`${first?'retry: 3000\n':''}event: ${event}\ndata: ${JSON.stringify(value)}\n\n`));
     first=false;
    };
   const close=()=>{if(closed)return;closed=true;stop();clearInterval(heartbeat);clearTimeout(deadline);request.signal.removeEventListener('abort',close);controller.close();};
   let chain=Promise.resolve();
   stop=watchHousekeeping(date,{
    change(change){chain=chain.then(async()=>{
     if(closed)return;const fresh=await authorizeSubscriber();
     if('response' in fresh||identity(auth)!==identity(fresh)){send('restricted',{});close();return;}
     send('revision',change);
    }).catch(()=>{send('unavailable',{});close();});},
    // A storage outage must not create a rapid EventSource reconnect/read loop.
    // Keep the bounded stream open; watcher recovery and its normal expiry own retries.
    error(){send('unavailable',{});},
    status(live){send(live?'connected':'recovering',{});},
   });
   heartbeat=setInterval(()=>send('heartbeat',{}),15000);
   deadline=setTimeout(()=>{
    if(!closed&&healthy)controller.enqueue(new TextEncoder().encode('retry: 250\n\n'));
    close();
   },55000);
   request.signal.addEventListener('abort',close,{once:true});
  },
  cancel(){closed=true;stop();clearInterval(heartbeat);clearTimeout(deadline);},
 });
 return new Response(stream,{headers:{'content-type':'text/event-stream','cache-control':'no-store, no-transform','x-accel-buffering':'no'}});
}
