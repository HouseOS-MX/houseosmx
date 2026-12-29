"use client";
import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getClientSecuritySnapshot,getServerSecuritySnapshot,scopedClientCacheKey,subscribeClientSecurity} from './client-security-context';

type Draft={id:string;fields:Record<string,string>};
const empty=():Draft=>({id:'',fields:{}});

/** Callers supply only editable work fields and identify the specific editor or record. */
export function useStaffDraft(scope:string){
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const key=security.identity&&!(security.phase==='PAUSED'&&security.reason==='authorization denied')?scopedClientCacheKey('staff-draft:'+scope,security):'';
 const active=useRef({key:'',draft:empty()});
 const [draft,setDraft]=useState<Draft>(empty);
 const [error,setError]=useState('');
 useLayoutEffect(()=>{
  let restored=empty();
  setError('');
  try{
   const raw=key?sessionStorage.getItem(key):null;
   if(raw){
    const data=JSON.parse(raw);
    if(typeof data.id!=='string'||!data.fields||typeof data.fields!=='object'||Array.isArray(data.fields)||!Object.values(data.fields).every(value=>typeof value==='string'))throw Error();
    restored=data;
   }
  }catch{setError('Draft recovery is unavailable in this tab. Keep it open until the save is confirmed.');}
  active.current={key,draft:restored};setDraft(restored);
 },[key]);
 function write(fields:Record<string,string>, clear=false){
  if(active.current.key!==key || key && getClientSecuritySnapshot().identity!==security.identity)throw Error('The active staff account changed. Reopen this editor.');
  const next=clear?empty():{id:active.current.draft.id||crypto.randomUUID(),fields};
  active.current={key,draft:next};setDraft(next);
  try{
   if(!key)throw Error();
   if(clear)sessionStorage.removeItem(key);else sessionStorage.setItem(key,JSON.stringify(next));
   setError('');
  }catch{setError('Draft recovery is unavailable in this tab. Keep it open until the save is confirmed.');}
  return next.id;
 }
 return {fields:active.current.key===key?draft.fields:{},error,
  read:()=>active.current.key===key?active.current.draft.fields:{},
  change:(name:string,value:string)=>write({...active.current.draft.fields,[name]:value}),
  update:(fields:Record<string,string>)=>write({...active.current.draft.fields,...fields}),
  forget:(names:string[])=>{
   const fields={...active.current.draft.fields};for(const name of names)delete fields[name];
   write(fields,Object.keys(fields).length===0);
  },
  operationId:()=>active.current.draft.id||write(active.current.draft.fields),
  clear:()=>write({},true)};
}

/** A receipt may arrive after a reload and before the original editor is reopened. */
export function clearConfirmedStaffDraft(operationId:string){
 settleStaffDraft(operationId,false);
}
// A cancelled submission is permanently fenced. Keep the operator's new-entry
// fields but never let a reopened draft submit the cancelled operation again.
export function renewCancelledStaffDraft(operationId:string){
 return settleStaffDraft(operationId,true);
}
function settleStaffDraft(operationId:string,renew:boolean){
 const security=getClientSecuritySnapshot();
 if(security.phase!=='VERIFIED'||!operationId)return;
 const prefix=scopedClientCacheKey('staff-draft:',security);
 try{for(let index=sessionStorage.length-1;index>=0;index--){
  const key=sessionStorage.key(index);
  if(!key?.startsWith(prefix))continue;
  const raw=sessionStorage.getItem(key);
  if(!raw)continue;
  let draft:Draft;
  try{draft=JSON.parse(raw)}catch{continue}
  if(draft?.id!==operationId)continue;
  if(renew)sessionStorage.setItem(key,JSON.stringify({...draft,id:crypto.randomUUID()}));
  else sessionStorage.removeItem(key);
  return true;
 }}catch{if(renew)throw Error('Could not restore the draft. Check browser storage and try again.')}
 return false;
}

/** Bind structured editor values to one staff- and record-scoped recovery entry. */
export function staffDraftField<T>(draft:ReturnType<typeof useStaffDraft>,name:string,initial:T):[T,(next:T|((previous:T)=>T))=>void] {
 function decode(raw:string|undefined):T {
  if(raw===undefined)return initial;
  try{return JSON.parse(raw) as T;}catch{return initial;}
 }
 function change(next:T|((previous:T)=>T)){
  const value=typeof next==='function'?(next as (previous:T)=>T)(decode(draft.read()[name])):next;
  if(value===null||value===undefined){draft.forget([name]);return;}
  draft.change(name,JSON.stringify(value));
 }
 return [decode(draft.fields[name]),change];
}

/** Remove every local editor for an entity when its privacy setting is withdrawn. */
export function clearStaffDraftScopes(prefix:string){
 const security=getClientSecuritySnapshot();
 if(!security.identity)return;
 const keyPrefix=scopedClientCacheKey("staff-draft:"+prefix,security);
 try{for(let i=sessionStorage.length-1;i>=0;i--){
  const key=sessionStorage.key(i);if(key?.startsWith(keyPrefix))sessionStorage.removeItem(key);
 }}catch{/* Recovery storage may already be inaccessible. */}
}

export function staffSubmissionId(draft:ReturnType<typeof useStaffDraft>,intent:string,key=""){
 const saved=draft.read();
 const idKey=key+"submissionId",intentKey=key+"submissionIntent";
 if(saved[intentKey]===intent&&saved[idKey])return saved[idKey];
 const id=crypto.randomUUID();
 draft.update({[intentKey]:intent,[idKey]:id});return id;
}
