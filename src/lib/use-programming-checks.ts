"use client";
import {useEffect,useRef,useState} from "react";
import {programmingScope} from "@/domain/frontdesk-programming";
type Envelope={revision:number;state:Record<string,boolean>|null};
export function useProgrammingChecks(date:string){
 const scope=programmingScope(date),url=`/api/shared/${scope}`;
 const canonical=useRef<Envelope>({revision:0,state:null});
 const saving=useRef(false);
 const generation=useRef(0);
 const activeScope=useRef(scope);activeScope.current=scope;
 const [state,setState]=useState<Record<string,boolean>>({});
 const [status,setStatus]=useState("LOADING");
 const [message,setMessage]=useState("");
 const accept=(value:Envelope)=>{canonical.current=value;setState(value.state||{});};
 useEffect(()=>{
  let cancelled=false;canonical.current={revision:0,state:null};setState({});setStatus("LOADING");setMessage("");
  const read=async()=>{if(saving.current)return;const started=generation.current;try{
   const response=await fetch(url,{cache:"no-store"});if(!response.ok)throw new Error(`Programming checks unavailable (${response.status}).`);
   const value=await response.json() as Envelope;if(!cancelled&&!saving.current&&started===generation.current){accept(value);setStatus("SYNCED");}
  }catch(error){if(!cancelled&&!saving.current&&started===generation.current){setStatus("UNAVAILABLE");setMessage(error instanceof Error?error.message:"Programming checks unavailable.");}}};
  void read();const timer=setInterval(()=>{if(document.visibilityState==="visible")void read();},10000);
  return()=>{cancelled=true;clearInterval(timer);};
 },[url]);
 const toggle=async(key:string)=>{
  if(saving.current||status!=="SYNCED")return;
  saving.current=true;generation.current++;setStatus("SAVING");setMessage("");
  const before=canonical.current;
  try{
   const response=await fetch(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({expectedRevision:before.revision,state:{...before.state,[key]:!before.state?.[key]}})});
   const body=await response.json();if(!response.ok)throw new Error(body.error||`Programming check was not saved (${response.status}).`);
   if(activeScope.current===scope){accept(body);setStatus("SYNCED");setMessage("Programming check saved and shared.");}
  }catch(error){
   if(activeScope.current!==scope)return;
   setMessage(error instanceof Error?error.message:"Programming check was not saved.");
   try{const response=await fetch(url,{cache:"no-store"});if(!response.ok)throw new Error();const value=await response.json();if(activeScope.current===scope){accept(value);setStatus("SYNCED");}}
   catch{if(activeScope.current===scope){accept(before);setStatus("UNAVAILABLE");}}
  }finally{saving.current=false;}
 };
 return{state,toggle,status,message};
}
