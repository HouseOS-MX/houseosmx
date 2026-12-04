import type {AccessProfile} from '@/config/access/permissions';

type Subject={id:string;role:string};
export type ClientSecuritySnapshot={generation:number;resetVersion:number;identity:string|null;phase:'UNBOUND'|'VERIFIED'|'PAUSED'|'SIGNED_OUT';reason:string};
const initial:ClientSecuritySnapshot={generation:0,resetVersion:0,identity:null,phase:'UNBOUND',reason:''};
let snapshot=initial;
const listeners=new Set<()=>void>();
const cachePrefix='houseos-security-cache:';
export const CLIENT_SECURITY_SIGNAL='houseos-security-change';
const list=(values:string[]|'ALL')=>values==='ALL'?'ALL':[...new Set(values)].sort();
/** Only the authenticated server subject and effective profile define this scope. */
export function clientSecurityIdentity(user:Subject,profile:AccessProfile|null,propertyId='8335835769864192'){
 return JSON.stringify([propertyId,user.id,user.role,profile?list(profile.properties):null,profile?list(profile.permissions):null]);
}
export const getClientSecuritySnapshot=()=>snapshot;
export const getServerSecuritySnapshot=()=>initial;
export function subscribeClientSecurity(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)};}
function purgeCaches(keepIdentity:string|null){
 try{
  const storage=window.sessionStorage,keep=keepIdentity===null?null:cachePrefix+encodeURIComponent(keepIdentity)+':';
  for(let i=storage.length-1;i>=0;i--){
   const key=storage.key(i);
   if(key?.startsWith(cachePrefix)&&key.includes(':staff-draft:')&&(!keep||!key.startsWith(keep))){
    if(key.includes(':staff-draft:front-desk-closing:')||key.includes(':staff-draft:staff-profile-photo:')||key.endsWith(':staff-draft:housekeeping-condition-work')){
     try{const fields=JSON.parse(storage.getItem(key)||'{}').fields||{};
      for(const [name,id] of Object.entries(fields))if((name==='photoId'||name.startsWith('photoId:'))&&typeof id==='string')void import('./staff-draft-photo').then(module=>module.removeDraftPhoto(id)).catch(()=>{});
     }catch{/* Still clear the inaccessible draft. */}
    }
    storage.removeItem(key);
   }
  }
 }catch{/* Browser storage can be disabled. */}
 try{const storage=window.localStorage;if(!storage)return;const keep=keepIdentity===null?null:cachePrefix+encodeURIComponent(keepIdentity)+':';
  for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key&&(key.startsWith(cachePrefix)&&(!keep||!key.startsWith(keep))||['houseos-v0.1-runtime','houseos-tools-v3'].some(legacy=>key===legacy||key.startsWith(legacy+':pending:'))))storage.removeItem(key);}
 }catch{/* Unavailable browser storage is never a source of authority. */}
}
export function announceClientSecurityChange(){try{window.localStorage.setItem(CLIENT_SECURITY_SIGNAL,Date.now()+':'+Math.random())}catch{}}
function publish(next:Omit<ClientSecuritySnapshot,'generation'>){snapshot={...next,generation:snapshot.generation+1};for(const listener of listeners)listener();}
export function establishClientSecurity(user:Subject,profile:AccessProfile|null,propertyId='8335835769864192'){
 const identity=clientSecurityIdentity(user,profile,propertyId),changed=snapshot.identity!==identity;
 if(snapshot.phase==='VERIFIED'&&!changed)return;
 const announce=changed&&snapshot.identity!==null;
 purgeCaches(identity);publish({identity,phase:'VERIFIED',reason:'',resetVersion:snapshot.resetVersion+(changed?1:0)});
 if(announce)announceClientSecurityChange();
}
/** A transport-only status failure pauses financial readers without discarding operational drafts. */
export function pauseClientSecurity(reason='verification unavailable',reset=false){
 if(snapshot.phase==='SIGNED_OUT'||snapshot.phase==='PAUSED'&&snapshot.reason===reason)return;
 if(snapshot.phase==='PAUSED'&&snapshot.reason==='authorization denied'&&!reset)return;
 if(reset)purgeCaches(null);
 publish({...snapshot,phase:'PAUSED',reason,resetVersion:snapshot.resetVersion+(reset?1:0)});
}
export function clearClientSecurity(){
 purgeCaches(null);publish({identity:null,phase:'SIGNED_OUT',reason:'signed out',resetVersion:snapshot.resetVersion+1});
}
export function isClientSecurityCurrent(captured:ClientSecuritySnapshot){return captured.generation===snapshot.generation;}
export function scopedClientCacheKey(storageKey:string,captured=snapshot){
 // Standalone non-authenticated hook tests do not represent a mounted House OS session.
 return captured.phase==='UNBOUND'?storageKey:cachePrefix+encodeURIComponent(captured.identity??'signed-out')+':'+storageKey;
}
export function retireLegacyClientCache(storageKey:string,scope:string){
 if(snapshot.phase==='UNBOUND')return;
 try{window.localStorage.removeItem(storageKey);window.localStorage.removeItem(storageKey+':pending:'+scope)}catch{}
}
export class ClientSecurityChangedError extends Error{constructor(){super('Access changed. Refresh under the current authenticated profile.');this.name='ClientSecurityChangedError';}}
export class SourceAuthorizationError extends Error{constructor(readonly status:number,message='Source access is no longer authorized.'){super(message);this.name='SourceAuthorizationError';}}
export function isAuthorizationFailure(error:unknown){return error instanceof SourceAuthorizationError||Boolean(error&&typeof error==='object'&&'status' in error&&[401,403].includes(Number(error.status)));}
export function rejectCurrentAuthorization(captured:ClientSecuritySnapshot){
 if(isClientSecurityCurrent(captured)&&(snapshot.phase==='VERIFIED'||snapshot.phase==='PAUSED'))pauseClientSecurity('authorization denied',true);
}
