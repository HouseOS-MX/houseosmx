'use client';
import {useEffect,useRef,useState} from 'react';
import {clearConfirmedStaffDraft,useStaffDraft} from '@/lib/use-staff-draft';
import {financialCalendarDate} from '@/domain/payment-reporting';
import type {ExpenseValues} from '@/domain/accounting-expenses';
import {CashExpense} from './CashExpense';

const endpoint='/api/money/cash/entry';
async function submit(body:object){
 const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
  body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const result=await response.json();
 if(response.ok&&result.confirmed===true&&/^EXP-[0-9a-f]{24}$/.test(result.code))return {code:String(result.code)};
 if(response.ok&&result.confirmed===false)return {code:''};
 if([400,403,409,413].includes(response.status))return {error:String(result.error||'Unable to post cash expense.')};
 throw Error('Save unconfirmed');
}

export default function DeskCashEntry({close}:{close:()=>void}){
 // Only the latest opaque operation ID is retained in this staff session.
 const last=useStaffDraft('desk-cash-confirmation');
 const operation=last.fields.operation;
 const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [checked,setChecked]=useState(''),[retry,setRetry]=useState(0);
 const submitting=useRef(false);
 const status=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!operation||operation===checked||submitting.current)return;
  let active=true;
  submit({action:'CHECK',operationId:operation}).then(result=>{
   if(!active)return;
   if(result.error){setError(result.error);return}
   if(result.code){clearConfirmedStaffDraft(operation);setCode(result.code)}
   else setError('No confirmation found. Review the original draft and retry it only once. If unsure, ask Accounting.');
   setChecked(operation);
  }).catch(()=>{if(active)setError('Could not check the last submission. Check again before posting.')});
  return ()=>{active=false};
 },[operation,checked,retry]);
 useEffect(()=>{if(code||error)status.current?.focus()},[code,error]);
 async function save(values:ExpenseValues,operationId:string,confirmation?:number){
  if(submitting.current)return false;
  submitting.current=true;setBusy(true);setError('');
  try{
   last.change('operation',operationId);
   const result=await submit({action:'POST',operationId,values,confirmation});
   if(result.error){last.clear();setError(result.error);return false}
   if(!result.code)throw Error('Missing receipt');
   setCode(result.code);setChecked(operationId);return true;
  }catch{
   setChecked('');setError('Save unconfirmed. Checking the original submission…');
   setRetry(n=>n+1);return false;
  }finally{submitting.current=false;setBusy(false)}
 }
 const checking=!!operation&&operation!==checked&&!busy;
 return <div className="action-scrim" style={{zIndex:200}}>
  <section className="action-drawer" role="dialog" aria-modal="true" aria-label="Cash expense">
   <div ref={status} tabIndex={-1} role="status" style={{overflowWrap:"anywhere"}} aria-live="polite">
    {code?<><h2>Cash expense saved</h2><p>Confirmation {code}. Give this code to Accounting for corrections.</p></>:
     <>{error||last.error||(checking?'Checking your last submission…':'')}</>}
   </div>
   {code||checking?<div className="actions">
    {code?<button className="btn primary" onClick={()=>{last.clear();setChecked('');setError('');setCode('')}}>New cash expense</button>:
     <button className="btn" onClick={()=>{setError('');setRetry(n=>n+1)}}>Check again</button>}
    <button className="btn" onClick={close}>Close</button>
   </div>:<CashExpense entryOnly today={financialCalendarDate(new Date().toISOString())!} rows={[]} busy={busy} save={save} cancel={close}/>}
  </section>
 </div>;
}
