import {getSharedDocumentMetadata} from './house-store';
import {cloudbedsWorkScope} from '@/domain/cloudbeds-work';
import {subscribeBackendRevisions,type RevisionNotice} from './backend-revision-bus';
export type HousekeepingChange=RevisionNotice;
type Listener={change:(value:HousekeepingChange)=>void;error:()=>void;status?:(live:boolean)=>void};
type Watch={listeners:Set<Listener>;revision:number|null;live:boolean;recovering:boolean;timer:ReturnType<typeof setTimeout>|null;stop:()=>void;closed:boolean;reading:Promise<void>|null};
const watches=new Map<string,Watch>();
export const HOUSEKEEPING_RECOVERY_DELAYS=[0,2000,5000] as const;
/** Push while connected. Only join/rejoin and a three-read outage burst query
 * metadata. No full-document observer and no permanent client polling loop. */
export function watchHousekeeping(date:string,listener:Listener){
 const scope=cloudbedsWorkScope(date);let watch=watches.get(scope);
 if(!watch){
  const current:Watch={listeners:new Set(),revision:null,live:false,recovering:false,timer:null,stop:()=>{},closed:false,reading:null};watch=current;watches.set(scope,current);
  const emit=(change:HousekeepingChange)=>{if(current.closed||change.revision<=(current.revision??-1))return;current.revision=change.revision;for(const s of current.listeners)s.change(change);};
  const read=()=>{
   if(current.reading)return current.reading;
   current.reading=(async()=>{try{const meta=await getSharedDocumentMetadata(scope);if(current.closed)return;const revision=meta?.revision??0;
    // A push can overtake this metadata response. Retain the newer high-water.
    if(revision<(current.revision??0))return;
    current.revision=revision;for(const s of current.listeners)s.change({scope,fromRevision:null,revision,keys:null});
   }catch{if(!current.closed)for(const s of current.listeners)s.error();}finally{current.reading=null;}})();return current.reading;
  };
  // Register transport first; metadata then closes the subscribe race.
  current.stop=subscribeBackendRevisions({
   change:notice=>{if(notice.scope===scope)emit(notice);},
   status:live=>{
    current.live=live;for(const s of current.listeners)s.status?.(live);
    if(live){current.recovering=false;if(current.timer)clearTimeout(current.timer);current.timer=null;void read();}
    else if(!current.recovering){current.recovering=true;let attempt=0;const recover=async()=>{await read();if(current.closed||!current.recovering)return;attempt++;if(attempt<HOUSEKEEPING_RECOVERY_DELAYS.length)current.timer=setTimeout(()=>void recover(),HOUSEKEEPING_RECOVERY_DELAYS[attempt]-HOUSEKEEPING_RECOVERY_DELAYS[attempt-1]);};void recover();}
   },
  });
 }
 const current=watch;current.listeners.add(listener);
 if(current.revision!==null)listener.change({scope,fromRevision:null,revision:current.revision,keys:null});
 listener.status?.(current.live);
 return()=>{current.listeners.delete(listener);if(!current.listeners.size){current.closed=true;if(current.timer)clearTimeout(current.timer);current.stop();watches.delete(scope);}};
}
