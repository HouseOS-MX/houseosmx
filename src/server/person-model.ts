import type {RosterPerson,ToolsState} from "@/domain/tools";
import {getSharedDocument,readSharedDocumentFields,listAllUsers,saveSharedDocument,type StoredUser} from "@/server/house-store";

export interface CanonicalPerson{
  id:string;
  userCode:string;
  displayName:string;
  active:boolean;
  operational:boolean;
  primaryFunction?:string;
  functions:string[];
  capabilities:string[];
  auth?:{userId:string;userCode:string;role:string;active:boolean};
  bindingIssue?:"AUTH_NOT_FOUND"|"DUPLICATE_AUTH_BINDING"|"CODE_MISMATCH"|"ACTIVE_WITHOUT_CODE";
  scheduleAssignmentIds:string[];
  trainingProgressIds:string[];
}

const toolsState=(value:unknown):Partial<ToolsState>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
function bindingIssue(person:RosterPerson,people:RosterPerson[],users:readonly StoredUser[]):CanonicalPerson["bindingIssue"]{
 if(!person.authUserId)return undefined;
 const user=users.find(row=>row.id===person.authUserId);
 if(!user)return "AUTH_NOT_FOUND";
 if(people.filter(row=>row.authUserId===person.authUserId).length!==1)return "DUPLICATE_AUTH_BINDING";
 if(user.active&&!user.userCode)return "ACTIVE_WITHOUT_CODE";
 if(person.userCode&&user.userCode&&person.userCode!==user.userCode)return "CODE_MISMATCH";
 return undefined;
}

/** Optional request-local user snapshot; no cache or cross-request authority reuse. */
export async function listCanonicalPeople(userSnapshot?:readonly StoredUser[]){const [doc,users]=await Promise.all([readSharedDocumentFields("tools",["people","scheduleAssignments","trainingProgress"]),userSnapshot??listAllUsers()]);const state=toolsState(doc?.state),people=state.people||[],claimed=new Set<string>();const out:CanonicalPerson[]=people.map(person=>{const issue=bindingIssue(person,people,users),user=person.authUserId&&!issue?users.find(row=>row.id===person.authUserId):undefined;if(user)claimed.add(user.id);const functions=person.functions||[];return{id:person.id,userCode:person.userCode||user?.userCode||"",displayName:person.name,active:person.active,operational:true,primaryFunction:person.primaryFunction,functions,capabilities:[...new Set([...(person.capabilities||[]),...functions])],auth:user?{userId:user.id,userCode:user.userCode,role:user.role,active:user.active}:undefined,bindingIssue:issue,scheduleAssignmentIds:(state.scheduleAssignments||[]).filter(row=>row.personId===person.id).map(row=>row.id),trainingProgressIds:(state.trainingProgress||[]).filter(row=>row.personId===person.id).map(row=>row.id)};});for(const user of users){if(claimed.has(user.id))continue;out.push({id:`auth-person:${user.id}`,userCode:user.userCode,displayName:user.displayName,active:user.active,operational:false,functions:[],capabilities:[],auth:{userId:user.id,userCode:user.userCode,role:user.role,active:user.active},scheduleAssignmentIds:[],trainingProgressIds:[]});}return out.sort((a,b)=>a.displayName.localeCompare(b.displayName));}

export function canonicalPersonInPopulation(userId:string,people:readonly CanonicalPerson[]){const matches=people.filter(person=>person.operational&&person.auth?.userId===userId);return matches.length===1?matches[0]:null;}
export async function canonicalPersonForUser(userId:string){return canonicalPersonInPopulation(userId,await listCanonicalPeople());}

export async function bindUserToPerson(userId:string,personId:string,actor:string){
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=toolsState(doc?.state),people=state.people||[],target=people.find(person=>person.id===personId);
  if(!target)throw new Error("Operational person not found.");
  if(target.staffType==='VOLUNTEER')throw new Error('Volunteers have profiles only.');
  if(people.some(person=>person.authUserId===userId&&person.id!==personId))throw new Error("Authentication user is already bound to another person.");
  if(target.authUserId&&target.authUserId!==userId)throw new Error("Operational person already has a different login.");
  const auth=(await listAllUsers()).find(row=>row.id===userId);if(!auth)throw new Error("Authentication user not found.");
  if(!target.active&&auth.active)throw new Error("An inactive Person cannot be bound to active login access. Reactivate the Person explicitly or suspend the login first.");
  if(target.userCode&&auth.userCode&&auth.userCode!==target.userCode)throw new Error(`User code mismatch. Person ${target.userCode} cannot be bound to login ${auth.userCode}.`);
  const next={...state,people:people.map(person=>person.id===personId?{...person,userCode:person.userCode||auth.userCode,authUserId:userId}:person)};
  const saved=await saveSharedDocument("tools",next,doc?.revision||0,actor);
  if(saved.ok)return(await listCanonicalPeople()).find(person=>person.id===personId)||null;
 }
 throw new Error("People state changed on another device. Try again.");
}

/** displayName is retained for caller compatibility; it never establishes identity. */
export async function resolvePersonId(input:{personId?:string;authUserId?:string;displayName?:string}){const people=(await listCanonicalPeople()).filter(person=>person.operational);if(input.personId){const person=people.find(row=>row.id===input.personId);return person&&(!input.authUserId||person.auth?.userId===input.authUserId)?person.id:undefined;}if(input.authUserId){const matches=people.filter(row=>row.auth?.userId===input.authUserId);return matches.length===1?matches[0].id:undefined;}return undefined;}
