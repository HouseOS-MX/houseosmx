import {getClientSecuritySnapshot,isClientSecurityCurrent,subscribeClientSecurity} from './client-security-context';
export type SharedChange={scope:string;fromRevision:number|null;revision:number;keys:string[]|null};
type Subscriber=(change:SharedChange)=>void;
const connections=new Map<string,{source:EventSource;listeners:Set<Subscriber>;close:()=>void}>();
/** One same-origin, cookie-authenticated connection per identity/scope in a screen. */
export function subscribeHousekeepingChanges(scope:string,onChange:Subscriber){
 if(!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope)||typeof EventSource==='undefined')return()=>{};
 let generation=-1,release=()=>{};
 const bind=()=>{
  const authority=getClientSecuritySnapshot();if(authority.generation===generation)return;
  generation=authority.generation;release();release=()=>{};
  if(authority.phase==='VERIFIED')release=subscribeBound(scope,onChange);
 };
 // Shared consumers can mount while the existing session is still being verified.
 const stop=subscribeClientSecurity(bind);bind();
 return()=>{stop();release();};
}
function subscribeBound(scope:string,onChange:Subscriber){
 if(!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope)||typeof EventSource==='undefined')return()=>{};
 const authority=getClientSecuritySnapshot();if(authority.phase!=='VERIFIED')return()=>{};
 const key=authority.generation+':'+scope;let entry=connections.get(key);
 if(!entry){
  const source=new EventSource(`/api/housekeeping/changes?date=${scope.slice(13)}`),listeners=new Set<Subscriber>();
  let unsubscribe=()=>{};
  const close=()=>{source.close();unsubscribe();connections.delete(key);};
  entry={source,listeners,close};connections.set(key,entry);
  source.addEventListener('revision',event=>{
   if(!isClientSecurityCurrent(authority))return close();
   let change:SharedChange;try{change=JSON.parse((event as MessageEvent).data)}catch{return;}
   if(change.scope!==scope||!Number.isSafeInteger(change.revision)||change.revision<0||change.keys!==null&&(!Array.isArray(change.keys)||change.keys.length>32||change.keys.some(k=>typeof k!=='string')))return;
   for(const listener of listeners)listener(change);
  });
  source.addEventListener('restricted',()=>{for(const listener of listeners)listener({scope,fromRevision:null,revision:0,keys:null});close();});
  // Network failures reconnect natively; the first message forces canonical gap recovery.
  source.addEventListener('unavailable',()=>{for(const listener of listeners)listener({scope,fromRevision:null,revision:0,keys:null});});
  unsubscribe=subscribeClientSecurity(()=>{if(!isClientSecurityCurrent(authority))close();});
 }
 entry.listeners.add(onChange);
 return()=>{entry!.listeners.delete(onChange);if(!entry!.listeners.size)entry!.close();};
}
