import {getSharedDocument,getSharedDocumentMetadata} from './house-store';
import {cloudbedsWorkScope} from '@/domain/cloudbeds-work';

export type HousekeepingChange={scope:string;fromRevision:number|null;revision:number;keys:string[]|null};
type Listener={change:(value:HousekeepingChange)=>void;error:()=>void};
type Watch={listeners:Set<Listener>;revision:number|null;fingerprints:Map<string,string>;timer:ReturnType<typeof setTimeout>|null;running:boolean};
const watches=new Map<string,Watch>();
export const HOUSEKEEPING_NOTICE_POLL_MS=2000;
/** One bounded metadata observer per scope/process. Messages contain no state,
 * actors or guest data. Durable revisions recover gaps across processes/reconnects. */
export function watchHousekeeping(date:string,listener:Listener){
 const scope=cloudbedsWorkScope(date);
 let watch=watches.get(scope);
 if(!watch){watch={listeners:new Set(),revision:null,fingerprints:new Map(),timer:null,running:false};watches.set(scope,watch);}
 const current=watch;current.listeners.add(listener);
 if(current.revision!==null)listener.change({scope,fromRevision:null,revision:current.revision,keys:null});
 const tick=async()=>{
  if(current.running||!current.listeners.size)return;current.running=true;
  try{
   const meta=await getSharedDocumentMetadata(scope),revision=meta?.revision??0;
   if(current.revision!==null&&revision<current.revision)throw new Error('Housekeeping revision regressed.');
   if(current.revision===null||revision>current.revision){
    const document=await getSharedDocument(scope),actual=document?.revision??0;
    if(current.revision!==null&&actual<current.revision)throw new Error('Housekeeping revision regressed.');
    const state=document?.state&&typeof document.state==='object'&&!Array.isArray(document.state)?document.state as Record<string,unknown>:{};
    const next=new Map(Object.entries(state).map(([key,value])=>[key,JSON.stringify(value)]));
    const keys=[...new Set([...next.keys(),...current.fingerprints.keys()])].filter(key=>next.get(key)!==current.fingerprints.get(key));
    const change={scope,fromRevision:current.revision,revision:actual,keys:current.revision===null||keys.length>32?null:keys};
    current.revision=actual;current.fingerprints=next;
    for(const subscriber of current.listeners)subscriber.change(change);
   }
  }catch{for(const subscriber of current.listeners)subscriber.error();}
  finally{current.running=false;if(current.listeners.size)current.timer=setTimeout(()=>void tick(),HOUSEKEEPING_NOTICE_POLL_MS);}
 };
 if(!current.running&&!current.timer)void tick();
 return()=>{current.listeners.delete(listener);if(!current.listeners.size){if(current.timer)clearTimeout(current.timer);current.timer=null;watches.delete(scope);}};
}
