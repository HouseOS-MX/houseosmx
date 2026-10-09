"use client";
import {useState,type FormEvent} from "react";
import type {RosterPerson} from "@/domain/tools";

type Login={user:{id:string;displayName:string;userCode:string;active:boolean};person:{id:string;operational:boolean}|null};
const normalized=(value:string)=>value.trim().toLocaleLowerCase();

export function PeopleIdentityReconciliation({people,logins,loaded,canBind,busy,onBind,pendingUserCodeReleases=[]}:{pendingUserCodeReleases?:string[];people:RosterPerson[];logins:Login[];loaded:boolean;canBind:boolean;busy:boolean;onBind:(personId:string,userId:string)=>Promise<void>}){
 const [personId,setPersonId]=useState(""),[userId,setUserId]=useState(""),[confirmed,setConfirmed]=useState(false);
 if(!loaded)return <section className="card tool-full"><h3>Identity reconciliation</h3><p className="policy">Login status is unavailable until access profiles load.</p></section>;
 const exceptions=people.filter(person=>{const login=logins.find(row=>row.user.id===person.authUserId);return !person.authUserId||!person.active||!login||!login.user.active||Boolean(login.user.userCode&&person.userCode&&person.userCode!==login.user.userCode)||normalized(person.name)!==normalized(login.user.displayName)||login.person?.id!==person.id;});
 const unboundLogins=logins.filter(login=>!people.some(person=>person.authUserId===login.user.id));
 const unboundPeople=people.filter(person=>!person.authUserId),selectedPerson=unboundPeople.find(person=>person.id===personId),selectedLogin=unboundLogins.find(login=>login.user.id===userId);
 const compatible=Boolean(selectedPerson&&selectedLogin&&(!selectedLogin.user.userCode&&!selectedLogin.user.active||!selectedPerson.userCode||selectedPerson.userCode===selectedLogin.user.userCode)&&(selectedPerson.active||!selectedLogin.user.active));
 const submit=async(event:FormEvent)=>{event.preventDefault();if(confirmed&&compatible)await onBind(personId,userId);};
 return <section className="card tool-full"><div className="cardhead"><h3>Identity reconciliation</h3><span>{exceptions.length} DIRECTORY EXCEPTIONS · {unboundLogins.length} UNBOUND LOGINS</span></div>
  <p className="policy">An explicit login binding establishes identity. Names are search hints. Inactive People and their history stay preserved; code snapshots remain historical. Only explicit safe release permits reuse.</p>
  <div className="rows">{exceptions.map(person=>{const login=logins.find(row=>row.user.id===person.authUserId),suggestions=!person.authUserId?logins.filter(row=>normalized(row.user.displayName)===normalized(person.name)):[];return <div className="row" key={person.id}><div><b>{person.name} · {person.userCode?`Last code ${person.userCode}`:"No access code assigned"}</b><p>{person.active?"Active Person":"Inactive Person"} · {person.authUserId?login?`${login.user.active?"Active":"Suspended"} login: ${login.user.displayName} · ${login.user.userCode?`Current code ${login.user.userCode}`:"NO CURRENT ACCESS CODE"}`:"Attached login not found":"UNBOUND"}</p>
   {(person.userCode&&pendingUserCodeReleases.includes(person.userCode)||login?.user.userCode&&pendingUserCodeReleases.includes(login.user.userCode))&&<p className="policy">RELEASE INCOMPLETE · RECONCILIATION REQUIRED. The login is suspended and the code is quarantined. Complete release before this code can be reused.</p>}
   {login&&person.authUserId&&login.user.userCode&&person.userCode&&person.userCode!==login.user.userCode?<p className="policy">Code mismatch — binding needs reconciliation.</p>:null}
   {login&&person.authUserId&&normalized(person.name)!==normalized(login.user.displayName)?<p className="policy">Person and login names differ. Confirm the records before changing either name.</p>:null}
   {login&&person.authUserId&&login.person?.id!==person.id?<p className="policy">This explicit binding is not usable. Resolve the missing, duplicate or mismatched binding.</p>:null}
   {suggestions.map(row=><p className="policy" key={row.user.id}>SUGGESTED — NOT BOUND: {row.user.displayName} · {row.user.userCode?`Current code ${row.user.userCode}`:"No current access code"}{row.person?.operational?" · already bound to another Person":""}. Human confirmation is required.</p>)}
  </div></div>;})}{unboundLogins.map(row=><div className="row" key={row.user.id}><div><b>{row.user.displayName} · {row.user.userCode?`Current code ${row.user.userCode}`:"No current access code"}</b><p>{row.user.active?"Active":"Suspended"} login · no explicit Person binding</p></div></div>)}</div>
  {canBind?<form onSubmit={submit}><div className="formgrid"><label><span className="eyebrow">Select unbound Person</span><select value={personId} onChange={event=>{setPersonId(event.target.value);setConfirmed(false);}}><option value="">Choose Person</option>{unboundPeople.map(person=><option key={person.id} value={person.id}>{person.name} · {person.userCode?`Last code ${person.userCode}`:"No code assigned"} · {person.active?"active":"inactive"}</option>)}</select></label><label><span className="eyebrow">Select unbound login</span><select value={userId} onChange={event=>{setUserId(event.target.value);setConfirmed(false);}}><option value="">Choose login</option>{unboundLogins.map(row=><option key={row.user.id} value={row.user.id}>{row.user.displayName} · {row.user.userCode?`Current code ${row.user.userCode}`:"No current access code"} · {row.user.active?"active":"suspended"}</option>)}</select></label></div>
   <label className="token"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/> I confirm that this login belongs to this Person.</label>
   <p className="policy">Current non-null codes must be compatible. Released inactive logins retain their explicit Person identity. An active login cannot be attached to an inactive Person. Existing bindings cannot be reassigned here.</p>
   <button className="btn primary" type="submit" disabled={busy||!confirmed||!compatible}>Bind selected login explicitly</button>
  </form>:<p className="policy">Authorized People management must resolve binding exceptions.</p>}
 </section>;
}
