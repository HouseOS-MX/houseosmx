import {withSaveSources} from './save-source';
import {AsyncLocalStorage} from 'node:async_hooks';
import type {StoredUser} from '@/server/house-store';
import type {HumanActorAttribution} from '@/domain/human-attribution';

type HumanRequest={user?:StoredUser;identity?:Promise<HumanActorAttribution>};
const requests=new AsyncLocalStorage<HumanRequest>();
/** Explicitly opt in human mutation routes. No global actor, cookie copying or
 * authority change: the existing session/permission checks still run inside. */
export function withHumanAttribution<Args extends unknown[],Result>(handler:(...args:Args)=>Promise<Result>){
 return(...args:Args)=>requests.run({},()=>withSaveSources(()=>handler(...args)));
}
/** Called only on a successful canonical session lookup, never from request JSON. */
export function captureAuthenticatedActor(user:StoredUser|null){
 const context=requests.getStore();
 if(context&&user){
  if(context.user&&context.user.id!==user.id)throw new Error('A human action cannot change authenticated principal.');
  context.user??={...user};
 }
 return user;
}
export async function currentHumanAttribution():Promise<HumanActorAttribution|undefined>{
 const context=requests.getStore();if(!context?.user)return undefined;
 const user=context.user;
 context.identity??=import('@/server/identity-audit').then(({identityAuditFields})=>identityAuditFields(user));
 return context.identity;
}
/** System reconciliation keeps its own authorship, even when triggered by a user. */
export const isSystemAuthor=(actor:string)=>actor!==requests.getStore()?.user?.displayName&&/^(SYSTEM\b|Cloudbeds webhook\b|Atlas private store\b)/i.test(actor);
export async function attributedOperationalEvent<T extends {source:string;actor:string;payload:Record<string,unknown>}>(event:T):Promise<T>{
 const identity=event.source==='SYSTEM'||isSystemAuthor(event.actor)?undefined:await currentHumanAttribution();
 return identity?{...event,payload:{...event.payload,...identity}}:event;
}
/** Use only in an actual human verification writer, never a source reconciler. */
export async function humanVerificationAttribution(){
 const actor=await currentHumanAttribution();
 return actor?{verifiedByUserId:actor.actorUserId,...(actor.actorPersonId?{verifierPersonId:actor.actorPersonId}:{}),humanAttribution:{verifiedBy:actor}}:{};
}
