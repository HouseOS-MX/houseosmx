import type {ScheduleTemplateSlot} from './schedule-templates';
import type {DefinitionState} from './schedule-responsibility-definitions';

type Slot=ScheduleTemplateSlot;
export type ScheduleColumn={key:string;name:string;department:Slot['department'];slot:Slot|null;hoursUnset?:boolean;housekeeping?:boolean;extra?:Set<string>;byDate?:Map<string,Slot>};
const suffix=(date:string)=>' · '+new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'}).format(new Date(date+'T12:00:00Z'));
export const occurrenceName=(position:string,date:string)=>position+suffix(date);
export function positionName(slot:Slot,date:string){
 const end=suffix(date),name=slot.name.trim();
 return name.endsWith(end)&&name.length>end.length?name.slice(0,-end.length).trim():name;
}

// Group for display only. Each cell still resolves to its exact dated identity.
// Recurring posts keep their own rules, even if a one-day post has a similar name.
export function scheduleColumns(columns:ScheduleColumn[],state:DefinitionState){
 const dated=new Map((state.scheduleResponsibilityDefinitions??[]).filter(row=>row.oneDay).map(row=>[row.responsibilityId,row.effectiveFrom]));
 const result:ScheduleColumn[]=[];
 for(const column of columns){
  const slot=column.slot,date=slot&&dated.get(slot.id);
  if(!slot||(!date&&!column.hoursUnset)){result.push(column);continue;}
  const name=date?positionName(slot,date):slot.name;
  const existing=result.find(item=>item.byDate&&item.department===slot.department&&item.name===name&&(!date||!item.byDate.has(date)));
  if(existing){
   if(date)existing.byDate!.set(date,slot);
   continue;
  }
  result.push({...column,name,byDate:new Map(date?[[date,slot]]:[])});
 }
 return result;
}
export function columnSlot(column:ScheduleColumn,date:string){
 return column.byDate?.get(date)??column.slot;
}
