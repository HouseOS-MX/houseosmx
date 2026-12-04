"use client";
import {useState} from 'react';
import {useStaffDraft} from './use-staff-draft';

export function useTemplateDraft<T extends {id:string}>(scope:string,selected:T|undefined,commit:(record:T,expected:T)=>Promise<unknown>){
 const store=useStaffDraft(scope+':'+(selected?.id||''));
 const [notice,setNotice]=useState('');
 const [saving,setSaving]=useState(false);
 const decode=(field:string):T|undefined=>{
  if(!selected||!store.fields[field])return selected;
  try{const row=JSON.parse(store.fields[field]);return row?.id===selected.id?row:selected;}catch{return selected;}
 };
 const draft=decode('record');
 const setDraft=(next:T)=>{
  if(selected&&next.id===selected.id)store.update({record:JSON.stringify(next),base:store.fields.base||JSON.stringify(selected)});
 };
 async function save(next=draft){
  if(!next||!selected||saving)return false;
  const expected=decode('base')||selected;
  const sent=JSON.stringify(next);
  setDraft(next);setSaving(true);setNotice('');
  try{
   await commit(next,expected);
   if(store.read().record===sent)store.clear();
   setNotice('Saved and confirmed.');return true;
  }catch(error){setNotice(error instanceof Error?error.message:'Save unconfirmed. Your draft is retained.');return false;}
  finally{setSaving(false);}
 }
 return {draft,setDraft,save,saving,notice:store.error||notice};
}
