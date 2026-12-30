"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {completeRoomChecks,sharedChecks,type DormInput,type DormReviews,type DormReview} from "@/domain/dorm-inspection";
import {getClientSecuritySnapshot,isClientSecurityCurrent} from "@/lib/client-security-context";

const path="/api/housekeeping/dorm";
type Snapshot={scope:string;rooms:DormReviews;revision:number};
function toggle(ids:string[],id:string){return ids.includes(id)?ids.filter(v=>v!==id):[...ids,id];}

export function useDormInspections(day:string,identity:string,enabled:boolean,refreshKey:number){
 const scope=JSON.stringify([identity,day,enabled]);
 const [snapshot,setSnapshot]=useState<Snapshot>();
 const [failed,setFailed]=useState(false);
 const [draft,setDraft]=useState<Record<string,string[]>>({});
 const sequence=useRef(0);
 const liveScope=useRef(scope);liveScope.current=scope;
 const refresh=useCallback(async()=>{
  if(!enabled||liveScope.current!==scope)return;
  const token=++sequence.current,security=getClientSecuritySnapshot();
  const current=()=>token===sequence.current&&isClientSecurityCurrent(security);
  try{
   const r=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error();
   const data=await r.json();
   if(data.day!==day||!data.rooms||!Number.isSafeInteger(data.revision))throw Error();
   if(!current())return;
   setFailed(false);
   setSnapshot(old=>old?.scope===scope&&old.revision>data.revision?old:{...data,scope});
   return data.rooms as DormReviews;
  }catch{if(current()){setFailed(true);setSnapshot(undefined);}}
 },[scope,day,enabled]);
 useEffect(()=>{setDraft({});setSnapshot(undefined);setFailed(false);return()=>{sequence.current++;};},[scope]);
 useEffect(()=>{void refresh();},[refresh,refreshKey]);
 const rooms=scope===snapshot?.scope?snapshot.rooms:undefined;
 function forBed(room:string,workId:string){
  const review=rooms?.[room],version=review?.version??0;
  const key=JSON.stringify([scope,room,workId,version]);
  const checks=draft[key]??[];
  const input:DormInput={room,day,version,checks};
  return {review,input,ready:!!rooms&&!review?.failure&&(!!review||completeRoomChecks(checks)),
   pending:!rooms,failed,refresh,check:(id:string)=>setDraft(all=>({...all,[key]:toggle(all[key]??[],id)}))};
 }
 return {rooms,refresh,forBed};
}

type Bed=ReturnType<ReturnType<typeof useDormInspections>['forBed']>;
function SharedChecks({checks,check,disabled}:{checks:string[];check:(id:string)=>void;disabled:boolean}){
 return <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(220px,100%),1fr))",gap:6}}>
  {sharedChecks.map(c=><label key={c.id} style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:12,lineHeight:1.35}}>
   <input type="checkbox" checked={checks.includes(c.id)} onChange={()=>check(c.id)} disabled={disabled}/>{c.label}
  </label>)}
 </div>;
}
function Result({review}:{review:DormReview}){
 return <strong style={{color:review.failure?"#8B4639":"#39815E"}}>
  {review.failure?"Dorm failed · "+review.failure.replace(/^Dorm failed · /,""):"✓ Dorm passed"} · {review.by} · {new Date(review.at).toLocaleTimeString("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"})} CDMX
 </strong>;
}
export function DormSection({bed,disabled,onFail}:{bed:Bed;disabled:boolean;onFail?:()=>void}){
 if(bed.pending)return <p role="status">{bed.failed?"Dorm result unavailable.":"Checking today’s dorm inspection…"} {bed.failed&&<button className="btn" onClick={()=>void bed.refresh()}>Retry</button>}</p>;
 if(bed.review)return <p><Result review={bed.review}/> · {bed.review.failure?"Resolve and reinspect before releasing beds. ":""}See Dorm inspections above to recheck.</p>;
 return <section>
  <h4>Dorm cleanliness and presentation · {bed.input.checks.length}/12</h4>
  <p>Once per dorm from 07:00 CDMX. Saved with the first verified bed.</p>
  <SharedChecks checks={bed.input.checks} check={bed.check} disabled={disabled}/>
  {onFail&&<button type="button" className="btn" onClick={onFail}>Fail dorm inspection</button>}
 </section>;
}
export function DormResults({rooms,refresh,canPass,canFail,inline=false}:{inline?:boolean;rooms:DormReviews|undefined;refresh:()=>Promise<DormReviews|undefined>;canPass:boolean;canFail:boolean}){
 const [edit,setEdit]=useState<{room:string;version:number;checks:string[];reason:string}>();
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const lock=useRef(false);
 async function save(review:DormReview,action:"RECHECK"|"FAIL"){
  if(lock.current||!edit)return;
  lock.current=true;setBusy(true);setNotice("Saving dorm inspection…");
  try{
   const security=getClientSecuritySnapshot();
   const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...edit,day:review.day,action}),signal:AbortSignal.timeout(20000)});
   const body=await response.json();
   if(!isClientSecurityCurrent(security))return;
   const confirmed=(await refresh())?.[review.room];
   if(!response.ok){setNotice(body.error||"Not saved. Refresh and check your access.");return;}
   if(!confirmed||confirmed.at!==body.review?.at||confirmed.version!==review.version+1)throw Error();
   setEdit(undefined);setNotice("Dorm inspection saved and confirmed.");
  }catch{setNotice("Save unconfirmed. Refresh and check the dorm result before trying again.");}
  finally{lock.current=false;setBusy(false);}
 }
 if(!rooms||!Object.keys(rooms).length)return notice?<p role="status">{notice}</p>:null;
 const rows=Object.values(rooms).sort((a,b)=>a.room.localeCompare(b.room,undefined,{numeric:true}));
 const results=<>
  {notice&&<p role="status">{notice}</p>}
  {rows.map(r=><section key={r.room}>
   <b>Dorm {r.room.slice(5)} · </b><Result review={r}/>
   {edit?.room===r.room&&edit.version===r.version?<div>
    {canPass&&<><h4>Reinspect dorm · {edit.checks.length}/12</h4>
     <SharedChecks checks={edit.checks} check={id=>setEdit({...edit,checks:toggle(edit.checks,id)})} disabled={busy}/>
     <button className="btn primary" disabled={busy||!completeRoomChecks(edit.checks)||!!edit.reason.trim()} onClick={()=>void save(r,"RECHECK")}>Save dorm pass</button></>}
    {canFail&&<><label>Reason for failure<input maxLength={500} disabled={busy} value={edit.reason} onChange={e=>setEdit({...edit,reason:e.target.value})}/></label>
     <button className="btn" disabled={busy||!edit.reason.trim()} onClick={()=>void save(r,"FAIL")}>Fail dorm inspection</button></>}
    <button className="btn" disabled={busy} onClick={()=>setEdit(undefined)}>Cancel</button>
   </div>:(canPass||canFail)&&<button className="btn" disabled={busy} onClick={()=>{setNotice("");setEdit({room:r.room,version:r.version,checks:[],reason:""});}}>Reinspect dorm {r.room.slice(5)}</button>}
  </section>)}
 </>;
 return inline?results:<details>
  <summary>Dorm inspections · {rows.length} today · {rows.filter(r=>r.failure).length} failed</summary>
  {results}
 </details>;
}
