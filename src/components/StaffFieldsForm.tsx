"use client";
import {useLayoutEffect,useRef,type FormHTMLAttributes} from "react";
import type {useStaffDraft} from "@/lib/use-staff-draft";

type Props=FormHTMLAttributes<HTMLFormElement>&{
  draft:ReturnType<typeof useStaffDraft>;
  allowed:ReadonlySet<string>;
  permitted:boolean;
};

/** Callers explicitly select ordinary editable fields. Credentials and file inputs are excluded. */
export function StaffFieldsForm({draft,allowed,permitted,children,...props}:Props){
  const form=useRef<HTMLFormElement>(null);
  function editable(node:Element):node is HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement{
    return (node instanceof HTMLTextAreaElement||node instanceof HTMLSelectElement||
      node instanceof HTMLInputElement&&!["password","file","hidden","submit","button"].includes(node.type))&&allowed.has(node.name);
  }
  useLayoutEffect(()=>{
    if(!permitted)return;
    const saved=draft.read();
    for(const node of Array.from(form.current?.elements||[])){
      if(!editable(node)||!Object.hasOwn(saved,node.name))continue;
      if(node instanceof HTMLInputElement&&node.type==="checkbox")node.checked=saved[node.name]==="true";
      else node.value=saved[node.name];
    }
  },[draft.fields,allowed,permitted]);
  return <form {...props} ref={form} onChange={event=>{
    const node=event.target;
    if(permitted&&node instanceof Element&&editable(node)){
      draft.change(node.name,node instanceof HTMLInputElement&&node.type==="checkbox"?String(node.checked):node.value);
    }
    props.onChange?.(event);
  }}>{children}{draft.error&&<p role="status">{draft.error}</p>}</form>;
}
