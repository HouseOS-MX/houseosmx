import {historicalActorSnapshot,type HumanActorAttribution} from '@/domain/human-attribution';

/** Historical authorship is rendered from the saved snapshot, without a current
 * People/code lookup. Functional owner labels do not use this component. */
export function ActorSnapshot({actor,name,code}:{actor?:HumanActorAttribution;name?:string;code?:string}){
 const snapshot=historicalActorSnapshot(actor,name,code);
 return <span>{snapshot.name|| (snapshot.userCode?`User ${snapshot.userCode}`:'Unknown author')}{snapshot.kind!=='IMMUTABLE'&&<small> · {snapshot.kind==='LEGACY CODE SNAPSHOT'?'Legacy code snapshot':'Legacy attribution'}</small>}</span>;
}
