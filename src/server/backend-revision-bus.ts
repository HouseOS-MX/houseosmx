/** Backend-only private Broadcast. Browsers receive the existing authorized SSE,
 * never this transport, its key, a table subscription or raw state. */
export type RevisionNotice={scope:string;fromRevision:number|null;revision:number;keys:string[]|null};
type Subscriber={change:(notice:RevisionNotice)=>void;status:(live:boolean)=>void};
type Config={url:string;key:string;property:string};
const property=()=>process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
function config():Config|null{
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim().replace(/\/$/,''),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(!url&&!key&&!process.env.VERCEL&&process.env.HOUSEOS_REQUIRE_MANAGED_DB!=='true')return null;
 if(!url||!key)throw new Error('Private revision transport is unavailable.');
 return{url,key,property:property()};
}
export function revisionNotice(value:unknown):RevisionNotice|null{
 if(!value||typeof value!=='object')return null;
 const n=value as RevisionNotice;
 if(!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(n.scope)||!Number.isSafeInteger(n.revision)||n.revision<1||n.fromRevision!==null&&(!Number.isSafeInteger(n.fromRevision)||n.fromRevision<0||n.fromRevision>=n.revision)||n.keys!==null&&(!Array.isArray(n.keys)||n.keys.length>32||n.keys.some(k=>typeof k!=='string'||!k||k.length>200)))return null;
 return{scope:n.scope,fromRevision:n.fromRevision,revision:n.revision,keys:n.keys};
}
export class PrivateRevisionBus{
 private listeners=new Set<Subscriber>();private socket:WebSocket|null=null;private live=false;private stopped=false;private retry=0;private ref=0;private pendingHeartbeat:string|null=null;
 private reconnect:ReturnType<typeof setTimeout>|null=null;private deadline:ReturnType<typeof setTimeout>|null=null;private idle:ReturnType<typeof setTimeout>|null=null;private heartbeat:ReturnType<typeof setInterval>|null=null;
 constructor(private settings:Config|null,private connect:(url:string)=>WebSocket=url=>new WebSocket(url),private post:typeof fetch=fetch,private channel:"housekeeping"|"bar-tv"="housekeeping"){}
 subscribe(subscriber:Subscriber){
  if(this.idle){clearTimeout(this.idle);this.idle=null;}this.listeners.add(subscriber);this.stopped=false;
  if(!this.settings){this.live=true;queueMicrotask(()=>{if(this.listeners.has(subscriber))subscriber.status(true);});}
  else if(this.live)queueMicrotask(()=>{if(this.listeners.has(subscriber))subscriber.status(true);});
  else{queueMicrotask(()=>{if(this.listeners.has(subscriber))subscriber.status(false);});if(!this.socket&&!this.reconnect)this.open();}
  return()=>{this.listeners.delete(subscriber);if(!this.listeners.size)this.idle=setTimeout(()=>this.close(),10000);};
 }
 private status(live:boolean){if(this.live===live)return;this.live=live;for(const subscriber of this.listeners)subscriber.status(live);}
 private clearConnection(){if(this.deadline)clearTimeout(this.deadline);if(this.heartbeat)clearInterval(this.heartbeat);this.deadline=null;this.heartbeat=null;this.pendingHeartbeat=null;const socket=this.socket;this.socket=null;socket?.close();}
 close(){this.stopped=true;if(this.reconnect)clearTimeout(this.reconnect);if(this.idle)clearTimeout(this.idle);this.reconnect=null;this.idle=null;this.clearConnection();this.status(false);}
 private failed(socket:WebSocket){
  if(socket!==this.socket)return;this.clearConnection();this.status(false);
  if(!this.stopped&&this.listeners.size&&!this.reconnect)this.reconnect=setTimeout(()=>{this.reconnect=null;this.open();},[1000,2000,5000,10000][Math.min(this.retry++,3)]);
 }
 private open(){
  if(!this.settings||this.stopped||!this.listeners.size)return;
  const c=this.settings,url=new URL(c.url.replace(/^http/,'ws')+'/realtime/v1/websocket');url.searchParams.set('apikey',c.key);url.searchParams.set('vsn','1.0.0');
  let socket:WebSocket;try{socket=this.connect(url.toString());}catch{this.reconnect=setTimeout(()=>{this.reconnect=null;this.open();},10000);return;}
  this.socket=socket;const topic=`realtime:houseos:${this.channel}:${c.property}`,join=String(++this.ref);
  const send=(event:string,payload:unknown,ref:string,channel=topic)=>socket.send(JSON.stringify({topic:channel,event,payload,ref,join_ref:channel===topic?join:null}));
  this.deadline=setTimeout(()=>this.failed(socket),8000);
  socket.addEventListener('open',()=>{
   if(socket!==this.socket)return;
   // Opaque API keys are gateway credentials, not JWT access_token values.
   send('phx_join',{config:{private:true,broadcast:{self:false,ack:false},presence:{enabled:false},postgres_changes:[]},...(!c.key.startsWith('sb_secret_')?{access_token:c.key}:{})},join);
  });
  socket.addEventListener('message',event=>{
   if(socket!==this.socket||typeof event.data!=='string'||event.data.length>16384)return;
   let frame:any;try{frame=JSON.parse(event.data);}catch{return;}
   if(frame.event==='phx_reply'&&frame.topic==='phoenix'&&frame.ref===this.pendingHeartbeat){this.pendingHeartbeat=null;return;}
   if(frame.topic!==topic)return;
   if(frame.event==='phx_reply'&&frame.ref===join){
    if(frame.payload?.status!=='ok')return this.failed(socket);
    if(this.deadline)clearTimeout(this.deadline);this.deadline=null;this.retry=0;this.status(true);
    this.heartbeat=setInterval(()=>{if(this.pendingHeartbeat)return this.failed(socket);this.pendingHeartbeat=String(++this.ref);send('heartbeat',{},this.pendingHeartbeat,'phoenix');},25000);return;
   }
   if(frame.event==='phx_error'||frame.event==='phx_close')return this.failed(socket);
   if(this.live&&frame.event==='broadcast'&&frame.payload?.event==='revision'){
    const notice=this.notice(frame.payload.payload);if(notice)for(const subscriber of this.listeners)subscriber.change(notice);
   }
  });
  socket.addEventListener('close',()=>this.failed(socket));socket.addEventListener('error',()=>this.failed(socket));
 }
 private notice(value:unknown):RevisionNotice|null{
  if(this.channel==='housekeeping')return revisionNotice(value);
  const n=value as RevisionNotice|null;
  return n?.scope==='bar-tv'&&Number.isSafeInteger(n.revision)&&n.revision>0?{scope:'bar-tv',fromRevision:null,revision:n.revision,keys:null}:null;
 }
 async publish(value:RevisionNotice){
  const notice=this.notice(value);if(!notice)return false;
  if(!this.settings){for(const subscriber of this.listeners)subscriber.change(notice);return true;}
  const c=this.settings,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),750);
  try{
   const response=await this.post(c.url+'/realtime/v1/api/broadcast',{method:'POST',signal:controller.signal,headers:{apikey:c.key,...(!c.key.startsWith('sb_secret_')?{authorization:`Bearer ${c.key}`} :{}),'content-type':'application/json'},body:JSON.stringify({messages:[{topic:`houseos:${this.channel}:${c.property}`,event:'revision',private:true,payload:notice}]})});
   if(response.body)await response.body.cancel();return response.ok;
  }catch{return false;}finally{clearTimeout(timer);}
 }
}
let bus:PrivateRevisionBus|undefined;
const current=()=>bus??(bus=new PrivateRevisionBus(config()));
export const subscribeBackendRevisions=(subscriber:Subscriber)=>current().subscribe(subscriber);
export async function publishBackendRevision(notice:RevisionNotice){try{return await current().publish(notice);}catch{return false;}}
export async function privateRevisionReadiness(){
 return new Promise<boolean>(resolve=>{let stop=()=>{};const timer=setTimeout(()=>{stop();resolve(false);},8500);stop=subscribeBackendRevisions({change:()=>{},status:live=>{if(live){clearTimeout(timer);stop();resolve(true);}}});});
}

const barGlobal=globalThis as typeof globalThis & {houseOSBarBus?:PrivateRevisionBus};
export function barDisplayBus(){
 return barGlobal.houseOSBarBus??=new PrivateRevisionBus(config(),undefined,undefined,'bar-tv');
}
export async function notifyBarDisplay(revision:number){
 try{if(!await barDisplayBus().publish({scope:'bar-tv',revision,keys:null,fromRevision:null}))console.warn('bar_tv_fallback_refresh');}
 catch{console.warn('bar_tv_fallback_refresh');}
}
