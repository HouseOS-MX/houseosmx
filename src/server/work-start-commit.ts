import {emptyRequirementLifecycle,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import type {SharedDocument} from "@/server/house-store";
import type {SharedWrite} from "@/server/shared-commit";

export const WORK_LIFECYCLE_SCOPE="requirement-lifecycle-v1";
/** Build clocks only after a work transition has validated; persist with that work. */
export function workStartClockWrite(document:SharedDocument|null,requirementId:string,actor:string,at:string):SharedWrite|null{
 const raw=document?.state;
 const state=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as {controls?:Record<string,RequirementLifecycleControl>}:{controls:{}};
 const controls=state.controls&&typeof state.controls==="object"&&!Array.isArray(state.controls)?state.controls:{};
 const current=controls[requirementId]||emptyRequirementLifecycle(requirementId,at);
 if(current.firstAcknowledgedAt&&current.firstActionAt)return null;
 const next={...current,firstAcknowledgedAt:current.firstAcknowledgedAt||at,firstAcknowledgedBy:current.firstAcknowledgedBy||actor,firstActionAt:current.firstActionAt||at,firstActionBy:current.firstActionBy||actor,updatedAt:at};
 return{scope:WORK_LIFECYCLE_SCOPE,state:{...state,controls:{...controls,[requirementId]:next}},expectedRevision:document?.revision||0};
}
