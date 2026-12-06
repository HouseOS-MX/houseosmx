import {guestMomentIsTerminal,validateGuestMomentHospitalityText,mergeGuestMomentState,normalizeGuestMomentState,projectGuestMomentPrivacy,type GuestMomentRecord,type GuestMomentState} from "@/domain/guest-moments";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="guest-moments";
async function readGuestMomentDocument(){const doc=await getSharedDocument(SCOPE);return{state:normalizeGuestMomentState(doc?.state),revision:doc?.revision||0,rawState:doc?.state as GuestMomentState|undefined};}
export async function readGuestMoments(){const {state,revision,rawState}=await readGuestMomentDocument();return{state:projectGuestMomentPrivacy(state,rawState),revision};}
/** Unprojected canonical state is restricted to the privacy-cleanup writer. */
export async function readGuestMomentsForPrivacyCleanup(){return readGuestMomentDocument();}
export async function getGuestMoment(key:string){return(await readGuestMoments()).state[key]||null;}
export async function saveGuestMoment(record:GuestMomentRecord,actor:string){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMomentDocument();if(record.celebrationForKey&&record.personalizationRetention!=="DO_NOT_RETAIN"){const parent=current.state[record.celebrationForKey];if(parent?.personalizationRetention==="DO_NOT_RETAIN"||parent?.status==="PREFERS_NO_ATTENTION")throw Error("The original birthday privacy/no-attention choice prevents this linked plan write.");}const merged=mergeGuestMomentState(current.state,{[record.key]:record}),next={...current.rawState,[record.key]:merged[record.key]};const saved=await saveSharedDocument(SCOPE,next,current.revision,actor);if(saved.ok)return{record:normalizeGuestMomentState(saved.document.state)[record.key],revision:saved.document.revision};}throw new Error("Guest Moment changed on another device. Try again.");}
/** Version the draft independently of the checked-in decision and its spending authority. */
export async function savePreArrivalPlan(source:GuestMomentRecord,plan:string,base:string,version:string,actor:string){
 const text=validateGuestMomentHospitalityText(plan);
 if(!text||text.length>3000)throw Error('Enter a birthday plan of up to 3,000 characters.');
 for(let attempt=0;attempt<4;attempt++){
  const {state,rawState,revision}=await readGuestMomentDocument();
  const current=state[source.key]??source;
  if(current.guestID!==source.guestID||current.reservationID!==source.reservationID||current.birthdayDate!==source.birthdayDate||
    guestMomentIsTerminal(current)||current.personalizationRetention==='DO_NOT_RETAIN'||current.decision)
   throw Error('This birthday can no longer accept a pre-arrival plan.');
  if(current.preArrivalPlan?.version===version&&current.preArrivalPlan.text===text&&current.preArrivalPlan.author===actor)return current;
  if((current.preArrivalPlan?.version??'')!==base)throw Error('Another staff member updated the draft. Reopen it before editing.');
  const record={...current,preArrivalPlan:{text,version,author:actor}};
  const saved=await saveSharedDocument(SCOPE,{...rawState,[record.key]:record},revision,actor);
  if(saved.ok)return record;
 }
 throw Error('The birthday draft changed while saving. Reopen it and try again.');
}

export async function saveGuestMomentState(state:GuestMomentState,actor:string){for(let attempt=0;attempt<4;attempt++){const current=await readGuestMomentDocument();const merged=mergeGuestMomentState(current.state,state),next={...current.rawState,...Object.fromEntries(Object.keys(state).map(key=>[key,merged[key]]))};const saved=await saveSharedDocument(SCOPE,next,current.revision,actor);if(saved.ok)return{state:normalizeGuestMomentState(saved.document.state),revision:saved.document.revision};}throw new Error("Guest Moments changed on another device. Try again.");}
