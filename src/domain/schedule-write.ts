import type {ToolsState} from './tools';
import {templateEqual} from './schedule-templates';

export const scheduleWriteKeys=['scheduleAssignments','schedulePublications','scheduleStatus','scheduleTemplateWeeks','scheduleTemplates','scheduleResponsibilityDefinitions'] as const;
export type ScheduleWriteKey=typeof scheduleWriteKeys[number];
export type ScheduleChange={key:ScheduleWriteKey;id:string;before:unknown;next:unknown};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const entries=(state:Partial<ToolsState>,key:ScheduleWriteKey):Map<string,unknown>=>key==='scheduleStatus'?new Map([['status',state[key]??null]]):key==='schedulePublications'?new Map(Object.entries(state[key]??{})):new Map((state[key]??[]).map(row=>[row.id,row]));

/** Only changed Schedule records cross the wire; no Event or People snapshots. */
export function scheduleChanges(before:ToolsState,next:ToolsState):ScheduleChange[]{
 for(const key of new Set([...Object.keys(before),...Object.keys(next)]))if(!scheduleWriteKeys.includes(key as ScheduleWriteKey)&&!templateEqual(before[key as keyof ToolsState],next[key as keyof ToolsState]))throw Error('Schedule editing cannot change unrelated Tools data.');
 return scheduleWriteKeys.flatMap(key=>{const old=entries(before,key),after=entries(next,key);return [...new Set([...old.keys(),...after.keys()])].filter(id=>!templateEqual(old.get(id),after.get(id))).map(id=>({key,id,before:old.get(id)??null,next:after.get(id)??null}));});
}
/** Compare each touched record, allowing independent Event/other-week writes. */
export function applyScheduleChanges(state:ToolsState,input:unknown):ToolsState{
 if(!Array.isArray(input)||input.length>500)throw Error('Invalid Schedule changes.');
 let next={...state};const used=new Set<string>();
 for(const value of input){const c=record(value),key=c.key as ScheduleWriteKey,id=c.id as string;
  if(!scheduleWriteKeys.includes(key)||typeof id!=='string'||!id||!('before' in c)||!('next' in c)||Object.keys(c).some(k=>!['key','id','before','next'].includes(k))||used.has(`${key}:${id}`))throw Error('Invalid or duplicate Schedule change.');
  used.add(`${key}:${id}`);const current=entries(next,key).get(id)??null;
  if(!templateEqual(current,c.before))throw Error('Schedule changed while you were editing. Refresh and review; nothing was overwritten.');
  if(key==='scheduleStatus'){if(id!=='status'||c.next===null)throw Error('Invalid Schedule status.');next={...next,scheduleStatus:c.next as ToolsState['scheduleStatus']};}
  else if(key==='schedulePublications'){const publications={...next.schedulePublications};if(c.next===null)throw Error('Schedule publication history cannot be deleted.');if(record(c.next).weekStart!==id)throw Error('Invalid publication week.');publications[id]=c.next as NonNullable<ToolsState['schedulePublications']>[string];next={...next,schedulePublications:publications};}
  else {if(c.next!==null&&record(c.next).id!==id)throw Error('Schedule identity cannot be changed.');const rows=(next[key]??[]) as {id:string}[];next={...next,[key]:[...rows.flatMap(row=>row.id===id?c.next===null?[]:[c.next]:[row]),...(current===null&&c.next!==null?[c.next]:[])]};}
 }
 return next;
}
