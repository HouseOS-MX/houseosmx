import type {RosterPerson,ToolsState} from "@/domain/tools";
import {getSharedDocument,listAllUsers,saveSharedDocument,type StoredUser} from "@/server/house-store";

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
  scheduleAssignmentIds:string[];
  trainingProgressIds:string[];
}

const normalized=(value:string)=>value.trim().toLocaleLowerCase();
const toolsState=(value:unknown):Partial<ToolsState>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
function matchedUser(person:RosterPerson,users:StoredUser[]){if(person.authUserId)return users.find(user=>user.id===person.authUserId);const matches=users.filter(user=>normalized(user.displayName)===normalized(person.name));return matches.length===1?matches[0]:undefined;}

export async function listCanonicalPeople(){const [doc,users]=await Promise.all([getSharedDocument("tools"),listAllUsers()]);const state=toolsState(doc?.state),people=state.people||[],claimed=new Set<string>();const out:CanonicalPerson[]=people.map(person=>{const user=matchedUser(person,users);if(user)claimed.add(user.id);const functions=person.functions||[];return{id:person.id,userCode:person.userCode||user?.userCode||"",displayName:person.name,active:person.active,operational:true,primaryFunction:person.primaryFunction,functions,capabilities:[...new Set([...(person.capabilities||[]),...functions])],auth:user?{userId:user.id,userCode:user.userCode,role:user.role,active:user.active}:undefined,scheduleAssignmentIds:(state.scheduleAssignments||[]).filter(row=>row.personId===person.id).map(row=>row.id),trainingProgressIds:(state.trainingProgress||[]).filter(row=>row.personId===person.id).map(row=>row.id)};});for(const user of users){if(claimed.has(user.id))continue;out.push({id:`auth-person:${user.id}`,userCode:user.userCode,displayName:user.displayName,active:user.active,operational:false,functions:[],capabilities:[],auth:{userId:user.id,userCode:user.userCode,role:user.role,active:user.active},scheduleAssignmentIds:[],trainingProgressIds:[]});}return out.sort((a,b)=>a.displayName.localeCompare(b.displayName));}

export async function canonicalPersonForUser(userId:string){return (await listCanonicalPeople()).find(person=>person.auth?.userId===userId)||null;}

export async function bindUserToPerson(userId:string,personId:string,actor:string){for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument("tools"),state=toolsState(doc?.state);const people=state.people||[];if(!people.some(person=>person.id===personId))throw new Error("Operational person not found.");if(people.some(person=>person.authUserId===userId&&person.id!==personId))throw new Error("Authentication user is already bound to another person.");const target=people.find(person=>person.id===personId);if(target?.authUserId&&target.authUserId!==userId)throw new Error("Operational person already has a different login.");const users=await listAllUsers();const auth=users.find(row=>row.id===userId);if(!auth)throw new Error("Authentication user not found.");if(target?.userCode&&auth.userCode!==target.userCode)throw new Error(`User code mismatch. Person ${target.userCode} cannot be bound to login ${auth.userCode}.`);const next={...state,people:people.map(person=>person.id===personId?{...person,userCode:person.userCode||auth.userCode,authUserId:userId}:person)};const saved=await saveSharedDocument("tools",next,doc?.revision||0,actor);if(saved.ok)return(await listCanonicalPeople()).find(person=>person.id===personId)||null;}throw new Error("People state changed on another device. Try again.");}

export async function autoBindExactName(user:StoredUser,actor:string){const doc=await getSharedDocument("tools"),state=toolsState(doc?.state),matches=(state.people||[]).filter(person=>!person.authUserId&&normalized(person.name)===normalized(user.displayName));if(matches.length!==1)return null;const target=matches[0];if(target.userCode&&target.userCode!==user.userCode)return null;return bindUserToPerson(user.id,target.id,actor);}

export async function resolvePersonId(input:{personId?:string;authUserId?:string;displayName?:string}){const people=await listCanonicalPeople();const personId=input.personId;if(personId&&people.some(person=>person.id===personId))return personId;const authUserId=input.authUserId;if(authUserId){const person=people.find(row=>row.auth?.userId===authUserId);if(person)return person.id;}const displayName=input.displayName;if(displayName){const matches=people.filter(row=>normalized(row.displayName)===normalized(displayName));if(matches.length===1)return matches[0].id;}return undefined;}
