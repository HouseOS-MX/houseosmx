import {AsyncLocalStorage} from 'node:async_hooks';

export type LiveSource='CLOUDBEDS'|'PARROT';
export const LIVE_REFRESH_MS=5*60_000;
export const LIVE_RETAIN_MS=15*60_000;
const context=new AsyncLocalStorage<{propertyId:string;source:LiveSource}>();
/** Server-only capability, never selected by query/header or an ordinary read. */
export function withLiveSourceRefresh<T>(propertyId:string,source:LiveSource,run:()=>Promise<T>){return context.run({propertyId,source},run);}
export function liveSourceRefreshAllowed(source:LiveSource,propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'){const current=context.getStore();return current?.source===source&&current.propertyId===propertyId;}
export function sourceAge(asOf:string){const at=Date.parse(asOf);return Number.isFinite(at)&&at<=Date.now()?Date.now()-at:Number.POSITIVE_INFINITY;}
export function retainedLiveValue<T extends {asOf:string;freshness:string;warning?:string}>(value:T|null,source:string):T{
 if(!value||sourceAge(value.asOf)>LIVE_RETAIN_MS)throw new Error(`${source} saved source is unavailable or expired. Current state is unknown; the coordinated refresh must confirm it.`);
 if(sourceAge(value.asOf)<=LIVE_REFRESH_MS)return value;
 return{...value,freshness:'STALE',warning:`${source} · LAST CONFIRMED. The original source time is retained; the scheduled refresh has not confirmed newer data.`};
}
