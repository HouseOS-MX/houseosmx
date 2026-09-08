import type {RuntimeState} from "@/domain/types";
import {operatingDateFor,rolloverRuntimeState} from "@/domain/operating-day";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {getSharedDocumentRaw,saveSharedDocument,type SharedDocument} from "@/server/house-store";
import {readOperatingMode} from "@/server/operating-mode";

type RolloverInput={actor:string;note:string;source?:"HOUSE_OS"|"SYSTEM"};

/** Canonical read barrier. Never publishes a Brief or caches yesterday's result. */
export async function ensureCurrentOperatingDay(input:RolloverInput={actor:"SYSTEM",note:"Operating-day read barrier",source:"SYSTEM"},initial?:SharedDocument|null){
 for(let attempt=0;attempt<3;attempt++){
  const current=attempt===0&&initial!==undefined?initial:await getSharedDocumentRaw("house");
  const targetDate=operatingDateFor();
  if(!current?.state)return{document:current,operatingDate:targetDate,rolledOver:false,stateInitialized:false,previousOperatingDate:null,revision:current?.revision||0};
  const state=current.state as RuntimeState;
  if(state.operatingDate===targetDate)return{document:current,operatingDate:targetDate,rolledOver:false,stateInitialized:true,previousOperatingDate:state.operatingDate,revision:current.revision};
  if(state.operatingDate&&state.operatingDate>targetDate)throw new Error("House operating date is ahead of the current operating day.");
  const mode=(await readOperatingMode()).state.mode;
  const next=rolloverRuntimeState(state,targetDate,new Date(),mode);
  const saved=await saveSharedDocument("house",next,current.revision,input.actor);
  if(!saved.ok)continue;
  // The canonical rollover itself appends DAY_ROLLOVER history atomically with the date.
  try{await appendAuditLedger({actor:input.actor,action:"OPERATING_DAY_ROLLOVER",scope:"house",target:targetDate,changedKeys:changedTopLevelKeys(state,next),source:input.source??"SYSTEM",beforeRevision:current.revision,afterRevision:saved.document.revision,note:`${input.note} · mode ${mode}`});}catch{}
  return{document:saved.document,operatingDate:targetDate,rolledOver:true,stateInitialized:true,previousOperatingDate:state.operatingDate,revision:saved.document.revision};
 }
 throw new Error("House state changed during operating-day rollover.");
}
