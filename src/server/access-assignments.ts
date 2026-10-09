import type {HumanAttributed} from '@/domain/human-attribution';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import type {Permission,PropertyScope} from "@/config/access/permissions";
import {appendAuditLedger,type SystemAuditEntry} from "@/server/audit-ledger";

export type UserAccessAssignment=HumanAttributed&{userId:string;permissions:"ROLE_DEFAULT"|"ALL"|Permission[];properties:PropertyScope;updatedAt:string;updatedBy:string};
type AccessState={assignments:Record<string,UserAccessAssignment>};
const normalize=(value:unknown):AccessState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{assignments:{}};const row=value as Record<string,unknown>;const assignments=row.assignments&&typeof row.assignments==="object"&&!Array.isArray(row.assignments)?row.assignments as Record<string,UserAccessAssignment>:{};return{assignments};};
export async function getUserAccessAssignment(userId:string){const doc=await getSharedDocument("access");return normalize(doc?.state).assignments[userId]||null;}
export async function listUserAccessAssignments(){const doc=await getSharedDocument("access");return normalize(doc?.state).assignments;}
export async function setUserAccessAssignment(userId:string,input:{permissions:"ROLE_DEFAULT"|"ALL"|Permission[];properties:PropertyScope},updatedBy:string,identity:Partial<Pick<SystemAuditEntry,"actorUserId"|"actorPersonId"|"actorUserCode"|"actorRole"|"targetPersonId">>={}){
  for(let attempt=0;attempt<3;attempt++){const doc=await getSharedDocument("access");const state=normalize(doc?.state);const before=state.assignments[userId]||null;const assignment:UserAccessAssignment={userId,permissions:input.permissions,properties:input.properties,updatedAt:new Date().toISOString(),updatedBy};const next={assignments:{...state.assignments,[userId]:assignment}};const saved=await saveSharedDocument("access",next,doc?.revision||0,updatedBy);if(saved.ok){await appendAuditLedger({actor:updatedBy,...identity,targetUserId:userId,action:"SET_USER_ACCESS",scope:"access",target:userId,changedKeys:["permissions","properties"],source:"HOUSE_OS",beforeRevision:doc?.revision||0,afterRevision:saved.document.revision,note:`${before?"Updated":"Created"} user access assignment.`}).catch(()=>{if(identity.actorUserId)throw new Error("Access assignment was saved, but its immutable audit record could not be recorded. Refresh and reconcile before repeating.");});return (saved.document.state as AccessState).assignments[userId];}}
  throw new Error("Access assignments changed on another device. Try again.");
}
