"use client";
import {useLayoutEffect,useRef,type FormHTMLAttributes} from "react";
import type {useStaffDraft} from "@/lib/use-staff-draft";

type Props=FormHTMLAttributes<HTMLFormElement>&{draft:ReturnType<typeof useStaffDraft>;permitted:boolean};
const editable=new Set(["actualContext","socialContext","note","fact","recommendation","plan","owner","readyBy","estimatedSpendMxn","actualSpendMxn","guestResponse","reason","celebrationDate","action","recognitionRecorded","preference","mandatoryPlanActionsComplete"]);
for(const fn of ["Front Desk","Bar","Activities","Management"]){
 editable.add("work:"+fn);editable.add("owner:"+fn);
}
function field(node:Element):node is HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement{
 return (node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement||node instanceof HTMLSelectElement)&&editable.has(node.name);
}
export function BirthdayDraftForm({draft,permitted,children,...props}:Props){
 const form=useRef<HTMLFormElement>(null);
 useLayoutEffect(()=>{
  if(!permitted)return;
  const saved=draft.read();
  for(const node of Array.from(form.current?.elements||[])){
   if(!field(node)||!Object.hasOwn(saved,node.name))continue;
   if(node instanceof HTMLInputElement&&node.type==="checkbox")node.checked=saved[node.name]==="true";
   else node.value=saved[node.name];
  }
 },[draft.fields,permitted]);
 return <form {...props} ref={form} onChange={event=>{
  const node=event.target;
  if(permitted&&node instanceof Element&&field(node))draft.change(node.name,node instanceof HTMLInputElement&&node.type==="checkbox"?String(node.checked):node.value);
  props.onChange?.(event);
 }}>{children}{draft.error&&<p role="status">{draft.error}</p>}</form>;
}
