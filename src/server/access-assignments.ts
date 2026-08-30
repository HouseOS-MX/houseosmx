import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import type {Permission,PropertyScope} from "@/config/access/permissions";

export type UserAccessAssignment={userId:string;permissions:"ROLE_DEFAULT"|"ALL"|Permission[];properties:PropertyScope;updatedAt:string;updatedBy:string};
type AccessState={assignments:Record<string,UserAccessAssignment>};
const normalize=(value:unknown):AccessState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{assignments:{}};const row=value as Record<string,unknown>;const assignments=row.assignments&&typeof row.assignments==="object"&&!Array.isArray(row.assignments)?row.assignments as Record<string,UserAccessAssignment>:{};return{assignments};};
export async function getUserAccessAssignment(userId:string){const doc=await getSharedDocument("access");return normalize(doc?.state).assignments[userId]||null;}
export async function listUserAccessAssignments(){const doc=await getSharedDocument("access");return normalize(doc?.state).assignments;}
export async function setUserAccessAssignment(userId:string,input:{permissions:"ROLE_DEFAULT"|"ALL"|Permission[];properties:PropertyScope},updatedBy:string){
  for(let attempt=0;attempt<2;attempt++){const doc=await getSharedDocument("access");const state=normalize(doc?.state);const assignment:UserAccessAssignment={userId,permissions:input.permissions,properties:input.properties,updatedAt:new Date().toISOString(),updatedBy};const next={assignments:{...state.assignments,[userId]:assignment}};const saved=await saveSharedDocument("access",next,doc?.revision||0,updatedBy);if(saved.ok)return assignment;}
  throw new Error("Access assignments changed on another device. Try again.");
}
