import {hasPermission,type AccessProfile} from '@/config/access/permissions';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
/** Mirrors canonical Requirement intervention authority; names/codes never grant access. */
export function canAccessAssignedTask(task:unknown,profile:AccessProfile,personId?:string|null){
 const row=object(task);
 return !row.assignedPersonId||row.assignedPersonId===personId||hasPermission(profile,'RESPONSIBLE_PERSON_SET')||(row.function==='Cleaning'&&hasPermission(profile,'HOUSEKEEPING_REASSIGN'));
}
export function projectAssignedTasks(tasks:unknown,profile:AccessProfile,personId?:string|null){return Array.isArray(tasks)?tasks.filter(t=>canAccessAssignedTask(t,profile,personId)):tasks;}
/** Preserve hidden tasks in partial snapshots, without permitting changes to them. */
export function prepareAssignedTaskWrite(before:unknown,after:unknown,profile:AccessProfile,personId?:string|null){
 const old=object(before),next=object(after);
 if(!Array.isArray(next.tasks))return {state:next,denial:null};
 const previous=Array.isArray(old.tasks)?old.tasks:[];
 for(const row of next.tasks){const prior=previous.find(t=>object(t).id===object(row).id);
  if(JSON.stringify(row)===JSON.stringify(prior))continue;
  if(!canAccessAssignedTask(prior||row,profile,personId)||!canAccessAssignedTask(row,profile,personId))return {state:next,denial:'This task is assigned to another Person.'};
 }
 const submitted=next.tasks;
 const tasks=previous.flatMap(t=>{const row=submitted.find((r:unknown)=>object(r).id===object(t).id);return row?[row]:canAccessAssignedTask(t,profile,personId)?[]:[t];});
 tasks.push(...submitted.filter((r:unknown)=>!previous.some(t=>object(t).id===object(r).id)));
 return {state:{...next,tasks},denial:null};
}
