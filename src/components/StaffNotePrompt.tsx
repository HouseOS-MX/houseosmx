"use client";
import {useEffect,useId,useRef,useState} from 'react';
import {useStaffDraft} from '@/lib/use-staff-draft';

type Question={group:string;label:string;initial:string};

/** Reopening an action on the same record restores each answer, including an unfinished one. */
export function useStaffNotePrompt(editor:string){
 const draft=useStaffDraft('staff-notes:'+editor);
 const [question,setQuestion]=useState<Question|null>(null);
 const waiting=useRef<((answer:string|null)=>void)|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const heading=useId();
 useEffect(()=>()=>{waiting.current?.(null);waiting.current=null;},[]);
 useEffect(()=>{
  const element=dialog.current;
  if(question&&element&&!element.open)element.showModal();
  return ()=>{if(element?.open)element.close();};
 },[question]);
 function ask(group:string,label:string,initial=''){
  if(waiting.current)return Promise.resolve(null);
  return new Promise<string|null>(resolve=>{waiting.current=resolve;setQuestion({group,label,initial});});
 }
 function finish(answer:string|null){
  const resolve=waiting.current;
  waiting.current=null;setQuestion(null);resolve?.(answer);
 }
 function clear(group:string){
  const prefix=JSON.stringify(group)+':';
  draft.forget(Object.keys(draft.read()).filter(key=>key.startsWith(prefix)));
 }
 const key=question?JSON.stringify(question.group)+':'+question.label:'';
 const value=draft.fields[key]??question?.initial??'';
 const element=question&&<dialog ref={dialog} aria-labelledby={heading} onCancel={event=>{event.preventDefault();finish(null);}}>
  <form onSubmit={event=>{event.preventDefault();finish(value);}}>
   <label><span id={heading}>{question.label}</span><textarea autoFocus value={value} onChange={event=>draft.change(key,event.target.value)}/></label>
   {draft.error&&<p role="alert">{draft.error}</p>}
   <div className="buttonrow"><button type="button" className="btn" onClick={()=>finish(null)}>Cancel</button><button type="submit" className="btn primary">Continue</button></div>
  </form>
 </dialog>;
 return {ask,clear,element};
}
