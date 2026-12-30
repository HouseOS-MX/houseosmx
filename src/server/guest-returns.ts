import {createHash} from 'node:crypto';
import type {GuestCase} from '@/domain/types';
import {supportsReturn,type ReturnSummary} from '@/domain/guest-return';
import {guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import type {WorkItem} from '@/domain/handover-work';
import {screeningSource,type ScreeningSource} from './guest-screening-source';
import {getSharedDocumentRaw,saveSharedDocument} from './house-store';

type Watch={
 ownerId:string;owner:string;due:string;by:string;at:string;
 identity?:{key:string;checkout:string};
 receipt?:{at:string;by:string;method:'Desk'|'Cloudbeds'};
};
type Book={version:1;records:Record<string,Watch>};
const scope='guest-returns-v1:'+guestCaseProperty;
const digest=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const caseKey=(row:GuestCase)=>digest([guestCaseProperty,row.id,row.time,row.reservationID]);
const usableId=(value:string|null|undefined):value is string=>!!value?.trim()&&!/^(?:0+|unknown|null|n\/a|undefined|-)$/i.test(value.trim());
const profileKey=(id:string)=>digest([guestCaseProperty,'guest',id]);

export class ReturnConflict extends Error{}
export function returnIdentity(row:GuestCase,source:ScreeningSource|null){
 if(!usableId(row.reservationID)||!source?.fresh||!source.asOf)return;
 const people=source.people.filter(p=>p.reservationID===row.reservationID);
 const person=people[0];
 if(people.length!==1||!person.inHouse||!usableId(person.guestID)||person.guestID===person.reservationID||
   source.people.some(p=>p!==person&&p.guestID===person.guestID))return;
 return {key:profileKey(person.guestID),checkout:person.checkOut};
}
export function returned(row:GuestCase,watch:Watch,source:ScreeningSource|null){
 if(!watch.identity||!source?.fresh||!source.asOf||!(Date.parse(source.asOf)>Date.parse(watch.at)))return false;
 const matches=source.people.filter(p=>p.inHouse&&p.guestID&&profileKey(p.guestID)===watch.identity!.key);
 return matches.length===1&&usableId(matches[0].reservationID)&&matches[0].reservationID!==row.reservationID&&matches[0].checkIn>=watch.identity.checkout;
}
export function returnSummary(watch:Watch,now:Date):ReturnSummary{
 return {owner:watch.owner,due:watch.due,automatic:!!watch.identity,confirmed:watch.receipt?.method,
  status:watch.receipt?'Check now':Date.parse(watch.due)<=now.getTime()?'Review due':'Waiting'};
}
async function loadBook(){
 if((process.env.CLOUDBEDS_PROPERTY_ID||guestCaseProperty)!==guestCaseProperty)throw Error('Incorrect property');
 const doc=await getSharedDocumentRaw(scope);
 const state:Book=doc?doc.state as Book:{version:1,records:{}};
 if(state?.version!==1||!state.records||Array.isArray(state.records)||Object.entries(state.records).some(([k,w])=>
  !/^[a-f0-9]{64}$/.test(k)||!w?.ownerId||!w.owner||!Number.isFinite(Date.parse(w.at))||!Number.isFinite(Date.parse(w.due))))
  throw Error('Return register unavailable');
 return {state,revision:doc?.revision??0};
}
async function currentGuests(now:Date){
 try{return await screeningSource(now,'solo-return')}catch{return null}
}
async function commit(state:Book,revision:number,actor:string){
 const result=await saveSharedDocument(scope,state,revision,actor);
 if(!result.ok)throw new ReturnConflict('A follow-up changed. Refresh and check before retrying.');
 if(result.document.scope!==scope||result.document.revision!==revision+1)throw Error('Return receipt unavailable');
}
const token=(row:GuestCase,w?:Watch)=>digest([caseKey(row),row.lifecycleVersion??0,row.status,w?.at,w?.receipt?.at]);

/** Retain positive check-in evidence across check-outs. Absent or stale data never
 * implies a return. A receipt can only raise attention, never resolve the case. */
export async function activeReturns(rows:GuestCase[],now=new Date()){
 const active=rows.filter(supportsReturn);
 const watches=new Map<string,Watch>();
 if(!active.length)return {watches,sourceIssue:false};
 const {state,revision}=await loadBook();
 const pending=active.filter(r=>{
  const watch=state.records[caseKey(r)];
  if(watch)watches.set(r.id,watch);
  return watch?.identity&&!watch.receipt;
 });
 if(!pending.length)return {watches,sourceIssue:false};
 const source=await currentGuests(now);
 if(!source?.fresh)return {watches,sourceIssue:true};
 const records={...state.records};
 let changed=false;
 for(const row of pending){
  const w=watches.get(row.id)!;
  if(!returned(row,w,source))continue;
  changed=true;
  const next:Watch={...w,receipt:{at:now.toISOString(),by:'SYSTEM',method:'Cloudbeds'}};
  records[caseKey(row)]=next;
  watches.set(row.id,next);
 }
 if(changed)await commit({version:1,records},revision,'SYSTEM · Guest return');
 return {watches,sourceIssue:false};
}
export async function changeReturn(row:GuestCase,input:Record<string,unknown>,actor:{id:string;displayName:string},recipient?:{id:string;name:string}){
 const {state,revision}=await loadBook(),key=caseKey(row),old=state.records[key];
 if(!supportsReturn(row)||input.token!==token(row,old))throw new ReturnConflict('Refresh this case before making a change.');
 const now=new Date(),at=now.toISOString();
 let watch:Watch;
 if(input.action==='schedule'&&recipient&&!old){
  let due:string;
  try{
   if(typeof input.due!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.due))throw Error();
   due=requirementTimestamp(input.due);
   if(Date.parse(due)<=now.getTime())throw Error();
  }catch{throw new ReturnConflict('Choose a future review time in Mexico City.')}
  const identity=returnIdentity(row,await currentGuests(now));
  watch={ownerId:recipient.id,owner:recipient.name,due,at,by:actor.id,...(identity?{identity}:{})};
 }else if(input.action==='confirm'&&old&&!old.receipt&&input.seen===true){
  watch={...old,receipt:{at,by:actor.id,method:'Desk'}};
 }else throw new ReturnConflict('Check the saved assignment and return status.');
 await commit({version:1,records:{...state.records,[key]:watch}},revision,actor.displayName);
 const saved=(await loadBook()).state.records[key];
 if(!saved||saved.at!==watch.at||saved.ownerId!==watch.ownerId||saved.due!==watch.due||
    watch.receipt&&saved.receipt?.at!==watch.receipt.at)throw Error('Saved return could not be confirmed');
 return saved;
}
export const returnToken=token;

/** Retain the single canonical guest-recovery row and its governed transfer,
 * blocker and earlier deadline. Secondary assignees see this same task. */
export function withReturn(item:WorkItem,watch:Watch,now:Date):WorkItem{
 const status=returnSummary(watch,now).status;
 const target=[watch.receipt?.at,watch.due,item.due].filter((d):d is string=>!!d&&Number.isFinite(Date.parse(d)))
  .sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
 return {...item,ownerId:item.ownerId||watch.ownerId,leadId:watch.ownerId,due:target,
  priority:status==='Waiting'||item.priority==='CRITICAL'?item.priority:'HIGH',
  status:'Guest return · '+status,href:item.href?item.href+'&return=1':null};
}
