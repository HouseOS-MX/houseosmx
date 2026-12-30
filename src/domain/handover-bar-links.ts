import {isBarChecklistDate,type BarChecklistPhase} from './bar-checklists';
import {barDeliveryDate} from './bar-replenishment';

// A destination identifies an existing record. No command, revision or
// permission is carried in these links. Always read the current source.
export const barChecklistLink=(date:string,phase:BarChecklistPhase)=>
 '/operations/bar?checklist='+date+'&phase='+phase;
export const barOrderLink=(date:string)=>'/operations/inventory?delivery='+date;

export function linkedBarChecklist(search:string):{date:string;phase:BarChecklistPhase}|null{
 const params=new URLSearchParams(search),date=params.get('checklist'),phase=params.get('phase');
 if(!isBarChecklistDate(date)||(phase!=='OPENING'&&phase!=='CLOSING'))return null;
 return {date,phase};
}
export function linkedBarOrder(search:string){
 const date=new URLSearchParams(search).get('delivery');
 return isBarChecklistDate(date)&&barDeliveryDate(date)===date?date:null;
}
