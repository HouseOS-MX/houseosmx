import {AsyncLocalStorage} from 'node:async_hooks';
import type {SharedDocument} from './house-store';

// Complete server reads only. Never serve a read or a confirmation from here.
// Hold a private copy so a caller cannot mutate its own authorization evidence.
const sources=new AsyncLocalStorage<Map<string,SharedDocument>>();
export function withSaveSources<T>(run:()=>T){return sources.run(new Map(),run);}
export function rememberSaveSource(document:SharedDocument|null){
 const store=sources.getStore();
 if(!store||!document||(!['tools','house'].includes(document.scope)&&!/^(?:housekeeping|frontdesk-closing)-\d{4}-\d{2}-\d{2}$/.test(document.scope)))return;
 store.set(document.scope,structuredClone(document));
}
export function takeSaveSource(scope:string,expected:number){
 const store=sources.getStore(),doc=store?.get(scope);
 if(!doc||doc.revision!==expected)return undefined;
 store!.delete(scope);
 return doc;
}
