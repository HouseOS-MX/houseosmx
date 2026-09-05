import {mergeGuestMomentState,normalizeGuestMomentState,type GuestMomentRecord,type GuestMomentState} from "@/domain/guest-moments";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="guest-moments";
export async function readGuestMoments(){const doc=await getSharedDocument(SCOPE);return{state:normalizeGuestMomentState(doc?.state),revision:doc?.revision||0};}
export async function getGuestMoment(key:string){return(await readGuestMoments()).state[key]||null;}
export async function saveGuestMoment(record:GuestMomentRecord,actor:string){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMoments();const next=mergeGuestMomentState(current.state,{[record.key]:record});const saved=await saveSharedDocument(SCOPE,next,current.revision,actor);if(saved.ok)return{record:normalizeGuestMomentState(saved.document.state)[record.key],revision:saved.document.revision};}throw new Error("Guest Moment changed on another device. Try again.");}
export async function saveGuestMomentState(state:GuestMomentState,actor:string){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMoments();const next=mergeGuestMomentState(current.state,state);const saved=await saveSharedDocument(SCOPE,next,current.revision,actor);if(saved.ok)return{state:normalizeGuestMomentState(saved.document.state),revision:saved.document.revision};}throw new Error("Guest Moments changed on another device. Try again.");}
