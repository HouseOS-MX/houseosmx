import {HOUSE_TIME_ZONE} from './operating-day';
import type {GuestSignalSummary} from './guest-experience-pulse';

const day=new Intl.DateTimeFormat('sv-SE',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
export const localSignalDate=(date=new Date())=>day.format(date);
export function signalAge(value:string|undefined,today=localSignalDate()){
 if(!value||!Number.isFinite(Date.parse(value)))return null;
 return (Date.parse(today)-Date.parse(localSignalDate(new Date(value))))/86400000;
}

// Group specific concerns within one standard. Sharing a standard alone is
// insufficient (e.g. slow check-in and poor reception service).
const aliases=new Map([
 ['listing-summary watch: shower hot water','Shower hot water'],
 ['guest reported cold showers','Shower hot water'],
 ['reported poor value and inconsistent activity pricing','Activity value and pricing'],
 ['guest questioned the value of the frida kahlo tour','Activity value and pricing'],
 ['reported poor reception service','Reception service'],
]);
type Topic={id:string;title:string;domain:string;standard_id:string|null};
export function topicLabel(row:Topic){
 const title=row.title.trim().toLowerCase().replace(/\s+/g,' ');
 return (row.domain==='GUEST_EXPERIENCE'&&aliases.get(title))||row.title.trim();
}
export function topicKey(row:Topic){
 if(!row.standard_id||!row.title.trim())return JSON.stringify(['single',row.id]);
 return JSON.stringify([row.domain,row.standard_id,topicLabel(row).toLowerCase().replace(/\s+/g,' ')]);
}
export const reviewDays=30;
const priority=['CRITICAL','ATTENTION','WATCH','INFO'];
export function guestCards(items:GuestSignalSummary[]){
 const groups=new Map<number,GuestSignalSummary[]>();
 items.forEach((item,index)=>{
  const key=item.group??(-1-index);
  const rows=groups.get(key)??[];
  rows.push(item);
  groups.set(key,rows);
 });
 return [...groups.values()].map(rows=>{
  const strongest=rows.reduce((best,row)=>priority.indexOf(row.severity)<priority.indexOf(best.severity)?row:best);
  return {latest:rows[0],strongest,rows,due:rows.some(row=>row.reviewDue)};
 });
}
