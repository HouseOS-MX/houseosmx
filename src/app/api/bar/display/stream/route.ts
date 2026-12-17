import {cookies} from 'next/headers';
import {cookieName,displayAllowed,pastWinners,scoreboard} from '@/server/bar-display';
import {barDisplayBus} from '@/server/backend-revision-bus';
import {getSharedDocumentMetadata} from '@/server/house-store';
import {worldBarScope} from '@/domain/world-at-bar';
import {worldBarProperty} from '@/server/world-at-bar';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function GET(request:Request){
 const token=(await cookies()).get(cookieName)?.value||'';
 const headers={'cache-control':'private, no-store, no-transform'};
 if(!await displayAllowed(token))return new Response(null,{status:401,headers});
 let dispose=()=>{};
 const stream=new ReadableStream<Uint8Array>({
  start(controller){
   const encoder=new TextEncoder();
   let done=false,running=false,again=false,revision=-1,day='',lastHistory=0;
   let stop=()=>{};
   function send(type:string,data:unknown){
    if(!done)controller.enqueue(encoder.encode('event: '+type+'\ndata: '+JSON.stringify(data)+'\n\n'));
   }
   function close(){
    if(done)return;
    done=true;stop();clearInterval(timer);clearTimeout(end);
    request.signal.removeEventListener('abort',close);
    try{controller.close();}catch{/* disconnected */}
   }
   async function sync(){
    if(done)return;
    if(running){again=true;return;}
    running=true;
    try{
     const [valid,meta]=await Promise.all([displayAllowed(token),getSharedDocumentMetadata(worldBarScope(worldBarProperty()))]);
     if(!valid){send('unpaired',{});close();return;}
     if(!meta&&revision>0)throw Error('Missing game');
     const now=Date.now();
     if((meta?.revision??0)!==revision||now-lastHistory>=60000){
      const view=await scoreboard();
      if(view.revision<revision)throw Error('Earlier game');
      revision=view.revision;send('score',view);
      if(view.date!==day||now-lastHistory>=60000){
       day=view.date;lastHistory=now;
       send('winners',await pastWinners().catch(()=>null));
      }
     }else send('pulse',{});
    }catch{send('unavailable',{});revision=-1;}
    finally{running=false;if(again&&!done){again=false;void sync();}}
   }
   const timer=setInterval(()=>void sync(),12000),end=setTimeout(()=>{send('rotate',{});close();},100000);
   dispose=close;
   request.signal.addEventListener('abort',close,{once:true});
   if(request.signal.aborted){close();return;}
   try{stop=barDisplayBus().subscribe({change:n=>{if(n.revision>revision)void sync();},status:live=>{if(live)void sync();}});}
   catch{console.warn('bar_tv_fallback_refresh');}
   void sync();
  },
  cancel(){dispose();}
 });
 return new Response(stream,{headers:{...headers,'content-type':'text/event-stream; charset=utf-8','x-accel-buffering':'no'}});
}
