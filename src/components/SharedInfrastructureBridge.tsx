"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {useAccessSession} from "@/components/AccessGate";

type Scope="house"|"tools";
type Envelope={scope:Scope;revision:number;state:Record<string,unknown>|null;updatedAt:string|null;updatedBy:string|null};
type ScopeState={revision:number;lastJson:string;ready:boolean;conflict:boolean;updatedBy?:string};
const storageKeys:Record<Scope,string>={house:"houseos-v0.1-runtime",tools:"houseos-tools-v3"};

function parse(raw:string|null){try{return raw?JSON.parse(raw) as Record<string,unknown>:{};}catch{return {};}}
function prepared(scope:Scope,value:Record<string,unknown>){if(scope!=="house")return value;const copy={...value};delete copy.role;return copy;}
function remoteForLocal(scope:Scope,remote:Record<string,unknown>,current:Record<string,unknown>,sessionRole:string){
  if(scope!=="house")return remote;
  return {...remote,role:current.role||sessionRole};
}

export function SharedInfrastructureBridge(){
  const {user,logout}=useAccessSession();
  const refs=useRef<Record<Scope,ScopeState>>({house:{revision:0,lastJson:"",ready:false,conflict:false},tools:{revision:0,lastJson:"",ready:false,conflict:false}});
  const [status,setStatus]=useState<"CONNECTING"|"SHARED"|"CONFLICT"|"OFFLINE">("CONNECTING");
  const [updatedBy,setUpdatedBy]=useState("");

  useEffect(()=>{
    let cancelled=false;let timer:ReturnType<typeof setInterval>|undefined;
    const initScope=async(scope:Scope)=>{
      const key=storageKeys[scope];const current=parse(window.localStorage.getItem(key));
      const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});if(!response.ok)throw new Error("shared state unavailable");
      const remote=await response.json() as Envelope;
      if(remote.state===null){
        const state=prepared(scope,current);const create=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state,expectedRevision:0})});
        if(!create.ok)throw new Error("could not initialize shared state");
        const saved=await create.json() as Envelope;refs.current[scope]={revision:saved.revision,lastJson:JSON.stringify(state),ready:true,conflict:false,updatedBy:saved.updatedBy||undefined};return false;
      }
      const remoteJson=JSON.stringify(remote.state);refs.current[scope]={revision:remote.revision,lastJson:remoteJson,ready:true,conflict:false,updatedBy:remote.updatedBy||undefined};
      const localPrepared=JSON.stringify(prepared(scope,current));
      if(localPrepared!==remoteJson){
        window.localStorage.setItem(key,JSON.stringify(remoteForLocal(scope,remote.state,current,user.role)));return true;
      }
      return false;
    };

    const syncScope=async(scope:Scope)=>{
      const ref=refs.current[scope];if(!ref.ready||ref.conflict)return;
      const key=storageKeys[scope];const current=parse(window.localStorage.getItem(key));const localState=prepared(scope,current);const localJson=JSON.stringify(localState);
      if(localJson!==ref.lastJson){
        // Background persistence should not make a healthy shared session look unstable.
        // Keep the visible state SHARED while the save is in flight; only surface
        // conditions that require attention (CONFLICT / OFFLINE).
        const response=await fetch(`/api/shared/${scope}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:localState,expectedRevision:ref.revision})});
        if(response.status===409){ref.conflict=true;setStatus("CONFLICT");return;}
        if(!response.ok)throw new Error("save failed");
        const saved=await response.json() as Envelope;ref.revision=saved.revision;ref.lastJson=localJson;ref.updatedBy=saved.updatedBy||undefined;setUpdatedBy(saved.updatedBy||user.displayName);setStatus("SHARED");return;
      }
      const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});if(!response.ok)throw new Error("poll failed");
      const remote=await response.json() as Envelope;
      if(remote.state&&remote.revision>ref.revision){
        ref.revision=remote.revision;ref.lastJson=JSON.stringify(remote.state);ref.updatedBy=remote.updatedBy||undefined;setUpdatedBy(remote.updatedBy||"");
        window.localStorage.setItem(key,JSON.stringify(remoteForLocal(scope,remote.state,current,user.role)));
        window.location.reload();
      }
    };

    (async()=>{
      try{
        // Providers restore their local backups in mount effects. A short delay lets that
        // complete before the first server migration snapshot is evaluated.
        await new Promise(r=>setTimeout(r,250));
        const reloadHouse=await initScope("house");const reloadTools=await initScope("tools");
        if(cancelled)return;
        if(reloadHouse||reloadTools){window.location.reload();return;}
        setUpdatedBy(refs.current.house.updatedBy||refs.current.tools.updatedBy||"");setStatus("SHARED");
        timer=setInterval(async()=>{try{await syncScope("house");await syncScope("tools");}catch{if(!cancelled)setStatus("OFFLINE")}},1200);
      }catch{if(!cancelled)setStatus("OFFLINE")}
    })();
    return()=>{cancelled=true;if(timer)clearInterval(timer)};
  },[user.displayName,user.role]);

  return <div style={{position:"fixed",right:14,bottom:14,zIndex:120,display:"flex",gap:6,alignItems:"center",fontSize:10}}>
    <span className={`tool-status ${status==="SHARED"?"published":status==="CONFLICT"?"draft":""}`} title={updatedBy?`Last shared update: ${updatedBy}`:"Shared server state"}>{user.displayName} · {status}</span>
    <Link className="btn" href="/tools/access" style={{padding:"6px 9px",fontSize:10}}>Team access</Link>
    <button className="btn" style={{padding:"6px 9px",fontSize:10}} onClick={()=>void logout()}>Logout</button>
  </div>;
}
