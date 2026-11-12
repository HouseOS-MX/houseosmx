import {appendAuditLedger} from "@/server/audit-ledger";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {normalizeOperatingModeState,transitionOperatingMode,type OperatingMode,type OperatingModeState} from "@/domain/operating-mode";
import {confirmedPrelaunchMode} from '@/domain/housekeeping-day-view';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const SCOPE="operating-mode";

export async function readOperatingMode(){
  const document=await getSharedDocument(SCOPE);
  return{
    prelaunchCalendarAdmission:confirmedPrelaunchMode(document?.state,PROPERTY_ID,document?.revision||0),
    revision:document?.revision||0,
    updatedAt:document?.updatedAt||null,
    updatedBy:document?.updatedBy||null,
    state:normalizeOperatingModeState(document?.state,PROPERTY_ID),
  };
}

export async function changeOperatingMode(input:{mode:OperatingMode;actor:string;reason:string;expectedRevision:number}){
  const current=await readOperatingMode();
  if(current.revision!==input.expectedRevision)return{ok:false as const,current};
  const next=transitionOperatingMode(current.state,input.mode,input.actor,input.reason);
  if(next===current.state)return{ok:true as const,document:current,auditWarning:undefined};
  const saved=await saveSharedDocument(SCOPE,next,current.revision,input.actor);
  if(!saved.ok)return{ok:false as const,current:await readOperatingMode()};
  let auditWarning:string|undefined;
  try{
    await appendAuditLedger({
      actor:input.actor,
      action:"CHANGE_OPERATING_MODE",
      scope:SCOPE,
      target:PROPERTY_ID,
      changedKeys:["mode","changedAt","changedBy","reason","history"],
      source:"HOUSE_OS",
      beforeRevision:current.revision,
      afterRevision:saved.document.revision,
      note:`${current.state.mode} → ${next.mode} · ${input.reason.trim()}`,
    });
  }catch(error){auditWarning=error instanceof Error?error.message:"Audit append failed";}
  return{ok:true as const,document:{revision:saved.document.revision,updatedAt:saved.document.updatedAt,updatedBy:saved.document.updatedBy,state:next},auditWarning};
}

export type OperatingModeDocument=Awaited<ReturnType<typeof readOperatingMode>>;
export type {OperatingModeState};
