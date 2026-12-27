'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {deskCategory,deskPurchaseTypes} from '@/domain/desk-cash';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {expenseBusiness,accountingTreatments,type AccountingTreatment,type ExpenseRow,type ExpenseValues} from '@/domain/accounting-expenses';
import {cashSources,cashAmountError,cashAmountWords,cashLimit,pesos,sameCashPurchase,type CashSource} from '@/domain/cash-expense';
import {useStaffDraft} from '@/lib/use-staff-draft';
import styles from './AccountingExpenses.module.css';

export function CashSpent({rows}:{rows:ExpenseRow[]}){
 const paid=rows.filter(r=>r.paidFromAccount==='CASH'&&r.paid&&r.currency==='MXN');
 if(!paid.length)return null;
 const sum=(items:ExpenseRow[])=>pesos(items.reduce((n,r)=>n+Math.round(r.amount*100),0)/100);
 return <details className={styles.cashTotals}>
  <summary>Cash spent · {sum(paid)} · {paid.length} entries</summary>
  <p>Full selected month by expense date, including non-P&amp;L purchases. Use the cash log for drawer balances.</p>
  {[...Object.entries(cashSources),['','Source not recorded']].map(([key,label])=>{
   const items=paid.filter(r=>(r.cashSource??'')===key);
   return items.length?<div key={key}>{label} · {sum(items)}</div>:null;
  })}
 </details>;
}

async function upload(file:File){
 const image=await createImageBitmap(file);
 const canvas=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(image.width,image.height));
 canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
 try{canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)}finally{image.close()}
 const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
 if(!blob||blob.size>3*1024*1024)throw Error('Use a smaller receipt photo.');
 const response=await fetch('/api/money/cash',{method:'POST',headers:{'content-type':'image/jpeg'},body:blob,signal:AbortSignal.timeout(30000)});
 const body=await response.json();
 if(!response.ok||!body.ok||!body.path)throw Error(body.error||'Receipt upload failed.');
 return String(body.path);
}

type Props={entryOnly?:boolean;today:string;rows:ExpenseRow[];busy:boolean;cancel:()=>void;save:(values:ExpenseValues,id:string,confirmation?:number)=>Promise<boolean>};
export function CashExpense({today,rows,busy,cancel,save,entryOnly=false}:Props){
 const categories=entryOnly?expenseTaxonomy.filter(deskCategory):expenseTaxonomy;
 const draft=useStaffDraft(entryOnly?'desk-cash-entry':'accounting-cash-expense'),f=draft.fields;
 const [review,setReview]=useState<ExpenseValues|null>(null),[error,setError]=useState(''),[uploading,setUploading]=useState(false);
 const [confirm,setConfirm]=useState('');
 const selected=useRef<File|null>(null);
 const title=useRef<HTMLHeadingElement>(null),lock=useRef(false);
 useEffect(()=>{title.current?.focus({preventScroll:true});title.current?.scrollIntoView({block:'start'})},[review]);
 const amount=/^\d+(?:\.\d{1,2})?$/.test(f.amount||'')?Number(f.amount):NaN,invalid=cashAmountError(amount);
 const category=categories.find(c=>c.level1+' / '+c.level2+' / '+c.level3===f.category);
 const date=f.date||today;
 const source=f.source as CashSource;
 const treatment=f.treatment as AccountingTreatment;
 const change=(name:string,value:string)=>{setError('');draft.change(name,value)};
 const recheck=!!review&&review.amount>=1000;
 const matches=/^\d+(?:\.\d{1,2})?$/.test(confirm)&&Number(confirm)===review?.amount;
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(lock.current||busy||uploading)return;
  if(review){
   if(recheck&&!matches)return;
   lock.current=true;
   try{
    let values=review;
    if(selected.current&&!review.receiptPath){
     setUploading(true);
     try{
      const receiptPath=await upload(selected.current);
      values={...review,receiptPath};
      draft.update({receipt:receiptPath,photo:''});
      selected.current=null;setReview(values);
     }catch{setError('Could not confirm the receipt photo. Nothing posted. Try a smaller JPEG or PNG.');return}
     finally{setUploading(false)}
    }
    if(rows.some(r=>sameCashPurchase(values,r))){setError('This receipt is already recorded. Check Saved expenses.');return}
    setError('');
    if(await save(values,draft.operationId(),recheck?Number(confirm):undefined))draft.clear();
   }finally{lock.current=false}
   return;
  }
  if(invalid||!category||!source||!treatment||!f.description?.trim())return;
  const values:ExpenseValues={amount,currency:'MXN',expenseDate:date,description:f.description.trim(),supplier:f.supplier?.trim()||'',reference:f.reference?.trim()||'',category,treatment,paid:true,paidFromAccount:'CASH',paymentDate:date,cashSource:source,paymentRequestId:null,barPurchaseId:null};
  if(rows.some(r=>sameCashPurchase(values,r))){setError('Possible duplicate. Check Saved expenses below. For separate purchases, use distinct receipt references.');return}
  if(!selected.current&&f.photo&&!f.receipt){setError('Reselect the receipt photo or remove it before continuing.');return}
  if(f.receipt)values.receiptPath=f.receipt;
  setError('');setConfirm('');setReview(values);
 }
 return <form className={styles.editor} aria-label="Cash expense" onSubmit={submit}>
  <fieldset className={styles.editorFields} disabled={busy||uploading}>
   <h3 ref={title} tabIndex={-1} className={styles.editorTitle}>{review?'Confirm cash expense':'New cash expense'}</h3>
   {review?<div className={styles.cashReview}>
    <strong>{pesos(review.amount)}</strong>
    <div>{cashAmountWords(review.amount)}</div>
    <p>{review.description} · {review.expenseDate} · {cashSources[review.cashSource!]}</p>
    {entryOnly?<p>{review.category.level3} · {deskPurchaseTypes[review.treatment as keyof typeof deskPurchaseTypes]}</p>:<p>{review.category.level3} · {expenseBusiness(review)==='BAR'?'Bar':'Hostel'} · {review.treatment==='PNL_COST'?'Posts directly to P&L costs':accountingTreatments[review.treatment]+' · outside P&L costs'}</p>}
    <p>{[review.supplier,review.reference,review.receiptPath||selected.current?'Receipt photo attached':''].filter(Boolean).join(' · ')}</p>
    {recheck&&<label>Re-enter amount in MXN<input inputMode="decimal" autoComplete="off" required value={confirm} onChange={e=>setConfirm(e.target.value)}/>{confirm&&!matches&&<small>Amounts must match.</small>}</label>}
   </div>:<>
    <div>Only for cash already spent. {entryOnly?'If already recorded, ask Accounting for a correction.':'If a Bar purchase or expense exists, edit it instead.'}</div>
    <div className={styles.cashFields}>
     <label>Amount MXN<input required inputMode="decimal" autoComplete="off" value={f.amount||''} onChange={e=>change('amount',e.target.value)}/></label>
     <label>Cash source<select required value={f.source||''} onChange={e=>change('source',e.target.value)}><option value="">Choose source</option>{Object.entries(cashSources).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>Expense and payment date<input type="date" max={today} required value={date} onChange={e=>change('date',e.target.value)}/></label>
    </div>
    <div aria-live="polite">{!f.amount?'Limit '+pesos(cashLimit):invalid||pesos(amount)+' · '+cashAmountWords(amount)}</div>
    <label>Description<input required maxLength={300} value={f.description||''} onChange={e=>change('description',e.target.value)}/></label>
    <label>Expense category<select required value={f.category||''} onChange={e=>draft.update({category:e.target.value,treatment:''})}>
     <option value="">Choose category</option>{categories.map(c=>{const key=c.level1+' / '+c.level2+' / '+c.level3;return <option value={key} key={key}>{key}</option>})}
    </select></label>
    {entryOnly?<label>Purchase type<select required value={f.treatment||''} onChange={e=>change('treatment',e.target.value)}>
     <option value="">Choose purchase type</option>
     {Object.entries(deskPurchaseTypes).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>:<label>P&amp;L treatment<select required value={f.treatment||''} onChange={e=>change('treatment',e.target.value)}>
     <option value="">Choose treatment</option>
     <option value="PNL_COST">Operating expense · post directly to P&amp;L</option>
     {Object.entries(accountingTreatments).filter(([id])=>!['PNL_COST','UNCLASSIFIED'].includes(id)).map(([id,label])=><option key={id} value={id}>{label} · outside P&amp;L</option>)}
    </select></label>}
    <div className={styles.cashFields}>
     <label>Supplier (optional)<input maxLength={200} value={f.supplier||''} onChange={e=>change('supplier',e.target.value)}/></label>
     <label>Receipt reference (optional)<input maxLength={150} value={f.reference||''} onChange={e=>change('reference',e.target.value)}/></label>
     <label>Receipt photo (optional)<input key={f.receipt||'photo'} type="file" accept="image/*" onChange={e=>{selected.current=e.target.files?.[0]??null;draft.update({photo:selected.current?'selected':'',receipt:''})}}/></label>
    </div>
    {(f.photo||f.receipt)&&<button type="button" className="btn" onClick={e=>{const file=e.currentTarget.form?.querySelector<HTMLInputElement>('input[type=file]');if(file)file.value='';selected.current=null;draft.update({photo:'',receipt:''})}}>{f.receipt||selected.current?'Photo attached · remove':'Remove photo'}</button>}
   </>}
   {(error||draft.error)&&<p role="alert">{error||draft.error}</p>}
   <div className="actions">
    <button key={review?'post':'review'} type="submit" className="btn primary" disabled={review?recheck&&!matches:!!invalid||!f.description?.trim()}>{uploading?'Checking receipt…':busy?'Confirming save…':review?'Post '+pesos(review.amount):'Review amount'}</button>
    {review&&<button type="button" className="btn" onClick={()=>{setError('');setReview(null)}}>Back to edit</button>}
    <button type="button" className="btn" onClick={cancel}>Close</button>
   </div>
  </fieldset>
 </form>
}
