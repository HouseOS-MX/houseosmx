import type {CommitEvent} from "@/server/shared-commit";
import {mergeGuestMomentState,normalizeGuestMomentState,type GuestMomentRecord,type GuestMomentState} from "@/domain/guest-moments";
import {getSharedDocument,saveSharedDocument,saveSharedDocuments} from "@/server/house-store";

const SCOPE="guest-moments";
export async function readGuestMoments(){const doc=await getSharedDocument(SCOPE);return{state:normalizeGuestMomentState(doc?.state),revision:doc?.revision||0};}
export async function getGuestMoment(key:string){return(await readGuestMoments()).state[key]||null;}
export async function saveGuestMoment(record:GuestMomentRecord,actor:string,events:readonly CommitEvent[]=[] ){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMoments();const next=mergeGuestMomentState(current.state,{[record.key]:record});const saved=await saveSharedDocuments([{scope:SCOPE,state:next,expectedRevision:current.revision}],actor,events);if(saved.ok)return{record:normalizeGuestMomentState(saved.documents[0].state)[record.key],revision:saved.documents[0].revision};}throw new Error("Guest Moment changed on another device. Try again.");}
export async function saveGuestMomentState(state:GuestMomentState,actor:string){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMoments();const next=mergeGuestMomentState(current.state,state);const saved=await saveSharedDocument(SCOPE,next,current.revision,actor);if(saved.ok)return{state:normalizeGuestMomentState(saved.document.state),revision:saved.document.revision};}throw new Error("Guest Moments changed on another device. Try again.");}

/** Recompute from the latest snapshot after a conflict; never replay stale user state. */
export async function updateGuestMoment(key:string,actor:string,update:(record:GuestMomentRecord)=>{record:GuestMomentRecord;events:readonly CommitEvent[]}){
 for(let attempt=0;attempt<4;attempt++){
  const current=await readGuestMoments(),record=current.state[key];
  if(!record)throw new Error("Guest Moment is not available from current Cloudbeds birthday truth.");
  const change=update(record);
  const saved=await saveSharedDocuments([{scope:SCOPE,state:{...current.state,[key]:change.record},expectedRevision:current.revision}],actor,change.events);
  if(saved.ok)return{record:normalizeGuestMomentState(saved.documents[0].state)[key],revision:saved.documents[0].revision};
 }
 throw new Error("Guest Moment changed on another device. Try again.");
}
