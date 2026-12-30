"use client";
import {ClockProfile,TimeClockAdmin} from '@/components/TimeClockAdmin';
import {volunteerEditor} from '@/domain/volunteers';
import {volunteerPage,volunteerUrl} from '@/domain/volunteers';
import {directorySearch} from "@/domain/directory-search";
import {goToPlanningSection} from "@/components/PlanningLinks";
import "@/components/directory-tools.css";
import {useStaffDraft} from "@/lib/use-staff-draft";

import {FormEvent,useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {allPermissions,permissionGroups,permissionLabels,positions,rolePermissions,type AccessProfile,type Permission,type Position} from "@/config/access/permissions";
import type {RosterPerson,ToolFunction} from "@/domain/tools";

import {StaffIdentity} from "@/components/StaffIdentity";
import {StaffPhotoEditor} from "@/components/StaffPhotoEditor";
import {PeopleAccessCodeRelease} from "@/components/PeopleAccessCodeRelease";
import {PeopleIdentityReconciliation} from "@/components/PeopleIdentityReconciliation";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {personRoleText,staffTypeText} from "@/domain/person-role-label";
import {validAccessCode} from "@/domain/user-code-policy";

const PROPERTY_ID="8335835769864192";
const functions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
type Mode="ROLE_DEFAULT"|"CUSTOM"|"ALL";
type AuthUser={id:string;userCode:string;displayName:string;role:Position;active:boolean};
type CanonicalPerson={id:string;userCode:string;displayName:string;active:boolean;operational:boolean;primaryFunction?:string;functions:string[];capabilities:string[];auth?:{userId:string;userCode:string;role:string;active:boolean};scheduleAssignmentIds:string[];trainingProgressIds:string[]};
type SavedPermissions=Permission[]|"ROLE_DEFAULT"|"ALL";
type AccessRow={deskAssignment?:SavedPermissions|null;customPermissions?:boolean;user:AuthUser;profile:AccessProfile|null;person:CanonicalPerson|null};
type AuthPayload={inviteOwnerEmail?:string;users:AccessRow[];nextUserCode:string;assignments?:Record<string,{permissions:unknown}>};
const cleanPermissions=(items:Permission[]|"ALL"|undefined)=>items==="ALL"?[...allPermissions]:(items||[]).filter(item=>allPermissions.includes(item));
const labelFor=(permission:Permission)=>permissionLabels[permission]||permission.replaceAll("_"," ").toLowerCase().replace(/(^|\s)\S/g,s=>s.toUpperCase());
const functionCsv=(items:string[]|undefined)=>(items||[]).join(", ");

export default function PeopleTool(){
 const entry=useStaffDraft("people-create");
 const {state,sync,updatePerson}=useToolsRuntime();
 const {profile,user:currentUser}=useAccessSession();
 const canManageVolunteers=volunteerEditor(state.people,currentUser);
 const [query,setQuery]=useState("");
 const [showInactive,setShowInactive]=useState(false);
 const [accessLoaded,setAccessLoaded]=useState(false);
 const [accessLoading,setAccessLoading]=useState(true);
 const [accessRows,setAccessRows]=useState<AccessRow[]>([]);
 const [nextCode,setNextCode]=useState("");
 const [inviteOwnerEmail,setInviteOwnerEmail]=useState('');
 const [accessError,setAccessError]=useState("");
 const [notice,setNotice]=useState("");
 const [busy,setBusy]=useState("");
 const loadAccess=async()=>{setInviteOwnerEmail('');setAccessLoading(true);setAccessLoaded(false);setNextCode("");try{const response=await fetch("/api/auth/users",{cache:"no-store"});const payload=await response.json() as Partial<AuthPayload>&{error?:string};if(!response.ok)throw new Error(payload.error||"Access profiles unavailable.");if(!Array.isArray(payload.users)||typeof payload.nextUserCode!=="string"||payload.nextUserCode!==""&&!validAccessCode(payload.nextUserCode))throw new Error("Access profiles unavailable.");const rows=payload.users.map(row=>{
   const assignment=payload.assignments?.[row.user.id];
   const stored=assignment?.permissions;
   // Front Desk profiles are filtered for use at the desk. Editing that projection
   // would drop stored selections and write back derived capabilities.
   let deskAssignment:SavedPermissions|null|undefined;
   if(row.profile?.frontDeskOnly){
    if(!assignment&&row.profile.mode==="ROLE")deskAssignment="ROLE_DEFAULT";
    else if(stored==="ROLE_DEFAULT"||stored==="ALL"||Array.isArray(stored)&&stored.every(p=>allPermissions.includes(p)))deskAssignment=stored;
    else deskAssignment=null;
   }
   return {...row,deskAssignment,customPermissions:Boolean(assignment&&stored!=="ROLE_DEFAULT")};
  });
  setAccessRows(rows);setNextCode(payload.nextUserCode);setInviteOwnerEmail(payload.inviteOwnerEmail||'');setAccessLoaded(true);setAccessError("");return rows;}catch(error){setAccessRows([]);setNextCode("");setAccessError(error instanceof Error?error.message:"Access profiles unavailable.");}finally{setAccessLoading(false);}};
 useEffect(()=>{const feedback=sessionStorage.getItem("houseos-people-notice-v1");if(feedback){setNotice(feedback);sessionStorage.removeItem("houseos-people-notice-v1");}void loadAccess()},[]);
 const reloadWithNotice=(message:string)=>{sessionStorage.setItem("houseos-people-notice-v1",message);window.location.reload();};
 const bindExisting=async(personId:string,userId:string)=>{setBusy("bind-existing");setAccessError("");try{const response=await fetch("/api/people",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({personId,userId})});const payload=await response.json() as {ok?:boolean;error?:string};if(!response.ok||!payload.ok)throw new Error(payload.error||"Binding was not saved.");reloadWithNotice("Explicit login binding saved. Find the attached login in the Person profile.");}catch(error){setAccessError(error instanceof Error?error.message:"Binding was not saved.");}finally{setBusy("");}};
 const reactivatePerson=async(person:RosterPerson)=>{setBusy(`reactivate-${person.id}`);setAccessError("");try{const response=await fetch("/api/people",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({personId:person.id,action:"REACTIVATE"})});const payload=await response.json() as {ok?:boolean;error?:string};if(!response.ok||!payload.ok)throw new Error(payload.error||"Person was not reactivated.");reloadWithNotice(`${person.name} is active again. Login access was not reactivated.`);}catch(error){setAccessError(error instanceof Error?error.message:"Person was not reactivated.");}finally{setBusy("");}};
 const [loginFilter,setLoginFilter]=useState("ALL");
 const [targetCode,setTargetCode]=useState("");
 useEffect(()=>{
   const openLogin=()=>{
     const code=window.location?.hash?.match(/^#login=([0-9]{2})$/)?.[1];
     if(validAccessCode(code)){setQuery(code);setLoginFilter("ALL");setTargetCode(code);}
   };
   openLogin();
   window.addEventListener?.("hashchange",openLogin);
   return ()=>window.removeEventListener?.("hashchange",openLogin);
 },[]);
 useEffect(()=>{
   if(!targetCode||!accessLoaded||sync.revision<=0||sync.status==="LOADING"||sync.status==="RESTRICTED")return;
   if(typeof document!=="undefined"&&targetCode===query){
     const result=document.getElementById("staff-directory");
     if(result)result.scrollIntoView({block:"start"});
   }
   setTargetCode("");
 },[targetCode,query,accessLoaded,sync.revision,sync.status]);
 // Only a saved auth ID joins a login to a profile. Hidden staff still own their logins.
 const byId=new Map(accessRows.map(row=>[row.user.id,row]));
 const assignedCodes=new Set(accessRows.map(row=>row.user.userCode));
 const accessFor=(person:RosterPerson)=>person.authUserId?byId.get(person.authUserId):undefined;
 const linkedIds=new Set(state.people.map(person=>person.authUserId));
 const searching=Boolean(query.trim());
 const includeAllLogins=searching||["ACTIVE","SUSPENDED","CUSTOM","STANDALONE"].includes(loginFilter);
 const people=useMemo(()=>state.people.filter(person=>showInactive||person.active||(includeAllLogins&&person.authUserId))
   .sort((a,b)=>Number(b.active)-Number(a.active)||a.name.localeCompare(b.name)),[state.people,showInactive,includeAllLogins]);
 const matches=directorySearch(query);
 const matchesFilter=(row:AccessRow)=>loginFilter==="ALL"||loginFilter===(row.user.active?"ACTIVE":"SUSPENDED")
   ||(loginFilter==="CUSTOM"&&row.customPermissions);
 const standalone=accessLoaded?accessRows.filter(row=>!linkedIds.has(row.user.id)
   &&(row.user.active||showInactive||includeAllLogins)
   &&(loginFilter==="STANDALONE"||matchesFilter(row))
   &&matches(row.user.displayName,row.user.userCode,row.user.role))
   .sort((a,b)=>Number(b.user.active)-Number(a.user.active)||a.user.displayName.localeCompare(b.user.displayName)):[];
 const visiblePeople=new Set(people.filter(person=>{
   const volunteer=person.staffType==="VOLUNTEER";
   const linked=accessLoaded&&!volunteer?accessFor(person):undefined;
   const missing=volunteer||(accessLoaded&&!person.authUserId)?"UNLINKED":"UNKNOWN";
   const included=linked?matchesFilter(linked):loginFilter==="ALL"||loginFilter===missing;
   // A historical code must not point at two different people after reassignment.
   const lastCode=!volunteer&&person.userCode&&!assignedCodes.has(person.userCode)?person.userCode:undefined;
   return included&&matches(linked?.user.displayName,linked?.user.userCode||lastCode,linked?.user.role,person.name,person.primaryFunction,
     functionCsv(person.functions),person.email,staffTypeText(person.staffType));
 }).map(person=>person.id));
 const resultCount=visiblePeople.size+standalone.length;
 const createPerson=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const form=event.currentTarget,fd=new FormData(form);const primary=String(fd.get("primaryFunction")||"Front Desk") as ToolFunction;const selected=functions.filter(fn=>fd.get(`fn-${fn}`)==="on");setBusy("create-person");setNotice("");setAccessError("");try{const response=await fetch("/api/people",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"CREATE",requestId:entry.operationId(),person:{name:String(fd.get("name")||"").trim(),primaryFunction:primary,staffType:String(fd.get("staffType")||"")||undefined,functions:selected.includes(primary)?selected:[primary,...selected],phone:String(fd.get("phone")||"").trim(),email:String(fd.get("email")||"").trim(),availability:String(fd.get("availability")||"").trim(),notes:String(fd.get("notes")||"").trim(),active:true,capabilities:[]}})});const payload=await response.json() as {ok?:boolean;person?:RosterPerson;error?:string};if(!response.ok||!payload.ok||!payload.person)throw new Error(payload.error||"Could not create person.");entry.clear();form.reset();reloadWithNotice(`${payload.person.name} created. NO CURRENT ACCESS CODE; enable login only when needed.`);}catch(error){setAccessError(error instanceof Error?error.message:"Could not create person.");}finally{setBusy("");}};
 const inviteOwner=async()=>{
  if(!inviteOwnerEmail||busy||!window.confirm('Give full Owner access to '+inviteOwnerEmail+' once they set their password?'))return;
  setBusy('invite-owner');setNotice('');
  try{
   const response=await fetch('/api/auth/users',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({inviteOwner:true,expectedRecipient:inviteOwnerEmail,role:'Owner',displayName:'Owner 1'})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Invitation unavailable.');
   setNotice('Invitation sent. Owner 1 stays inactive until the password is set.');
  }catch(error){setNotice(error instanceof Error?error.message:'Check delivery before retrying.');}
  finally{await loadAccess();setBusy('');}
 };
 const createAccess=async(person:RosterPerson,input:{userCode:string;pin:string;role:Position})=>{setBusy(`access-${person.id}`);setNotice("");try{const response=await fetch("/api/auth/users",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({personId:person.id,displayName:person.name,userCode:input.userCode,pin:input.pin,role:input.role,permissions:"ROLE_DEFAULT",properties:[PROPERTY_ID]})});const payload=await response.json() as {user?:AuthUser;error?:string;auditWarning?:string};if(!response.ok||!payload.user)throw new Error(payload.error||"Could not create access.");reloadWithNotice(`${person.name} now has explicitly bound House OS access as User ${payload.user.userCode}.${payload.auditWarning?` ${payload.auditWarning}`:""}`);}catch(error){setAccessError(error instanceof Error?error.message:"Could not create access.");}finally{setBusy("");}};
 const [confirmation,setConfirmation]=useState<{kind:"DEACTIVATE"|"RELEASE_CODE";person:RosterPerson;row?:AccessRow}|null>(null);
 const codeAction=async(person:RosterPerson,row:AccessRow,action:"RELEASE_CODE"|"ASSIGN_CODE",confirmed=false)=>{
  const code=row.user.userCode||person.userCode;
  if(action==="RELEASE_CODE"&&!confirmed){setConfirmation({kind:"RELEASE_CODE",person,row});return;}
  setBusy(`code-${row.user.id}`);setNotice("");setAccessError("");
  try{const response=await fetch("/api/auth/users",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({userId:row.user.id,action,...(action==="RELEASE_CODE"?{expectedCode:code}:{userCode:row.user.userCode||nextCode})})});const payload=await response.json() as {ok?:boolean;code?:string;error?:string};if(!response.ok&&payload.code==="RECONCILIATION_REQUIRED"){reloadWithNotice(payload.error||"RELEASE INCOMPLETE · RECONCILIATION REQUIRED");return;}if(!response.ok||!payload.ok)throw new Error(payload.error||"Code lifecycle was not completed.");reloadWithNotice(action==="RELEASE_CODE"?`USER ${payload.code} RELEASED FOR REUSE. ${person.name}'s login stays suspended and history stays with this Person.`:`${person.name} has active login access as USER ${payload.code}. The same Person/Auth identity and existing access assignment were retained.`);}catch(error){setAccessError(error instanceof Error?error.message:"Code lifecycle was not completed.");await loadAccess();}finally{setBusy("");}
 };
 const saveAccess=async(row:AccessRow,input:{displayName:string;role:Position;active:boolean;mode:Mode;selected:Permission[];allProperties:boolean})=>{
  setBusy(`save-${row.user.id}`);setNotice("");
  const permissions=input.mode==="CUSTOM"?input.selected:input.mode;
  try{
   const response=await fetch("/api/auth/users",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({userId:row.user.id,displayName:input.displayName,role:input.role,active:input.active,permissions,properties:input.allProperties?"ALL":[PROPERTY_ID]})});
   const payload=await response.json() as {error?:string;auditWarning?:string};
   if(!response.ok)throw new Error(payload.error||"Access update failed.");
   const rows=await loadAccess();
   if(!rows)return;
   const saved=rows.find(item=>item.user.id===row.user.id);
   if(!saved||saved.user.active!==input.active||saved.user.role!==input.role||
      (saved.profile?.frontDeskOnly&&JSON.stringify(saved.deskAssignment)!==JSON.stringify(permissions))){
    setAccessError("Could not confirm the saved selection. Review the current access before trying again.");
    return;
   }
   setNotice(`${input.displayName} access saved.${saved.profile?.frontDeskOnly?" Front Desk limits still apply.":""}${!input.active?" Previous sessions revoked.":""}${payload.auditWarning?` ${payload.auditWarning}`:""}`);
  }catch(error){setAccessError(error instanceof Error?error.message:"Access update failed.");}finally{setBusy("");}
 };
 const resetPin=async(row:AccessRow,pin:string)=>{setBusy(`pin-${row.user.id}`);try{const response=await fetch("/api/auth/users",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({userId:row.user.id,pin})});const payload=await response.json() as {error?:string;auditWarning?:string};if(!response.ok)throw new Error(payload.error||"PIN reset failed.");setNotice(`${row.user.displayName} PIN reset. Previous sessions were revoked; fresh login is required.${payload.auditWarning?` ${payload.auditWarning}`:""}`);if(row.user.id===currentUser.id)window.location.reload();}catch(error){setAccessError(error instanceof Error?error.message:"PIN reset failed.");}finally{setBusy("");}};
 const removePerson=async(person:RosterPerson,access:AccessRow|undefined,confirmed=false)=>{
  if(!confirmed){setConfirmation({kind:"DEACTIVATE",person,row:access});return;}
  setBusy(`remove-${person.id}`);setNotice("");setAccessError("");
  try{
   const response=await fetch("/api/people",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({personId:person.id})});const payload=await response.json() as {ok?:boolean;mode?:"DELETE"|"DEACTIVATE";error?:string};if(!response.ok||!payload.ok)throw new Error(payload.error||"Could not remove person from Staff Directory.");
   reloadWithNotice(payload.mode==="DELETE"?`${person.name} was removed. ${person.userCode?`Last code ${person.userCode} remains retired.`:"No access code was assigned."}`:`${person.name} was deactivated; attached login was suspended and sessions revoked. Person identity, history and User ${person.userCode} were preserved.`);
  }catch(error){setAccessError(error instanceof Error?error.message:"Could not remove person from Staff Directory.");await loadAccess();}finally{setBusy("");}
 };
 if(sync.revision<=0||sync.status==='LOADING'||sync.status==='RESTRICTED')return <div className="page tools-page"><PageHeader eyebrow="Tools / People" title="People"/><ToolsNav/><section className="card"><h3>{sync.status==='LOADING'?'Loading saved People':'Saved People unavailable'}</h3><p className="policy" role="status">{sync.status==='LOADING'?'Waiting for the saved staff directory. Account details alone do not establish current People records.':'The saved staff directory could not be confirmed. Starter or retained records are not shown as current; directory and account changes are unavailable.'}</p></section></div>;
 return <div className="page tools-page directory-tools people-directory"><PageHeader eyebrow="People" title="People" right={<Link href="/tools/users" className="btn">Users + permissions</Link>}/><ToolsNav/>{canManageVolunteers&&<div className="actions"><Link className="btn primary" href={volunteerPage+"?new=1"}>Add volunteer</Link><Link className="btn" href={volunteerPage}>Volunteer profiles</Link></div>}
  {sync.status==='OFFLINE'&&<section className="card"><h3>Last confirmed saved People</h3><p className="policy" role="status">Current directory status is unavailable. Showing the last confirmed saved directory; changes are disabled until the connection recovers. Unsaved form entries remain in place.</p></section>}
  <TimeClockAdmin revision={sync.revision}>
  <fieldset disabled={sync.status==='OFFLINE'} style={{border:0,padding:0,margin:0,minWidth:0}}>
  {confirmation&&<section className="card" role="alertdialog" aria-labelledby="people-lifecycle-confirmation"><h3 id="people-lifecycle-confirmation">{confirmation.kind==="RELEASE_CODE"?`Release USER ${confirmation.row?.user.userCode||confirmation.person.userCode} for reuse?`:`Delete / deactivate ${confirmation.person.name}?`}</h3><p>{confirmation.kind==="RELEASE_CODE"?`History stays with ${confirmation.person.name} and the same permanent Person/Auth identities. The login stays suspended. Only the two-digit code becomes reusable.`:"An attached login or operational history requires deactivation with identity and history preserved. Attached access is suspended and every session revoked. A current code stays assigned until explicit safe release. Without login or history, the directory entry is removed and its last code is permanently retired."}</p><div className="buttonrow"><button className="btn" onClick={()=>setConfirmation(null)}>Cancel</button><button className="btn primary" disabled={busy!==""} onClick={()=>{const selected=confirmation;setConfirmation(null);void (selected.kind==="RELEASE_CODE"?codeAction(selected.person,selected.row!,"RELEASE_CODE",true):removePerson(selected.person,selected.row,true));}}>{confirmation.kind==="RELEASE_CODE"?"Confirm code release":"Confirm deactivation"}</button></div></section>}
  {notice&&<section className="card"><p className="policy">{notice}</p></section>}{accessError&&<section className="card"><p className="policy"><b>PEOPLE:</b> {accessError}</p></section>}
  {inviteOwnerEmail&&accessLoaded&&<section className="card"><h3>Owner 1</h3><p>Full Owner access for {inviteOwnerEmail} after password setup.</p><button className="btn" type="button" disabled={!!busy} onClick={()=>void inviteOwner()}>Send setup link</button></section>}
  <div className="tool-grid">
   <section className="card tool-main" tabIndex={-1} id="staff-directory">
    <div className="cardhead"><h3>Staff directory</h3><span>{state.people.filter(p=>p.active).length} active · {state.people.filter(p=>!p.active).length} inactive</span></div>
    <div className="directory-filters">
      <label>Find a person or login<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, code, function or role"/></label>
      <label>Login access<select value={loginFilter} disabled={!accessLoaded} onChange={e=>setLoginFilter(e.target.value)}>
        <option value="ALL">All logins</option><option value="STANDALONE">Standalone logins</option><option value="ACTIVE">Active login</option>
        <option value="SUSPENDED">Suspended login</option><option value="UNLINKED">No linked login</option>
        <option value="CUSTOM">Custom access</option><option value="UNKNOWN">Login unavailable</option>
      </select></label>
      {!includeAllLogins&&<button className="btn" type="button" aria-pressed={showInactive} onClick={()=>setShowInactive(value=>!value)}>{showInactive?"Hide inactive":"Show inactive"}</button>}
      <button className="btn back-to-list" type="button" onClick={()=>goToPlanningSection("add-person")}>Add person</button>
    </div>
    <div className="directory-count"><span role="status">
      {accessLoaded?(resultCount===0?"No matches":`${resultCount} result${resultCount===1?"":"s"}`):accessLoading?"Checking logins…":"Logins unavailable"}
    </span>
      {(query||loginFilter!=="ALL")&&<button type="button" className="btn" onClick={()=>{setQuery("");setLoginFilter("ALL")}}>Clear filters</button>}
    </div>
    {standalone.length>0&&<section className="standalone-logins" aria-label="Standalone logins">
      <h4 className="eyebrow">Standalone logins</h4>
      <ul>{standalone.map(({user})=><li className="standalone-login" key={user.id}>
        <strong>{user.displayName}</strong>
        <span>{user.userCode?`Current code ${user.userCode}`:"No current code"} · {user.role}</span>
        <span className={`tool-status ${user.active?"published":"archived"}`}>{user.active?"Active":"Suspended"}</span>
      </li>)}</ul>
    </section>}
    <div className="template-list">{people.map(person=>{const access=accessFor(person);const shifts=state.scheduleAssignments.filter(row=>row.personId===person.id);const training=state.trainingProgress.filter(row=>row.personId===person.id);return <PersonCard canManageVolunteers={canManageVolunteers} hidden={!visiblePeople.has(person.id)} key={person.id} person={person} access={access} accessLoaded={accessLoaded} accessLoading={accessLoading} shifts={shifts.length} training={training.length} nextCode={nextCode} releaseCertified={Boolean(person.userCode&&state.recyclableUserCodes?.includes(person.userCode))} releasePending={Boolean((access?.user.userCode&&state.pendingUserCodeReleases?.includes(access.user.userCode))||(person.userCode&&state.pendingUserCodeReleases?.includes(person.userCode)))} canRelease={Boolean(profile&&hasPermission(profile,"USER_EDIT")&&hasPermission(profile,"USER_SUSPEND"))} canRestore={Boolean(profile&&hasPermission(profile,"USER_EDIT")&&hasPermission(profile,"USER_REACTIVATE"))} onRelease={()=>codeAction(person,access!,"RELEASE_CODE")} onRestore={()=>codeAction(person,access!,"ASSIGN_CODE")} busy={busy} onSave={async (patch,original)=>{setBusy(`profile-${person.id}`);setNotice("");setAccessError("");try{await updatePerson(person.id,patch,original);setNotice(`${patch.name||person.name} profile saved.`);return true;}catch(error){setAccessError(error instanceof Error?error.message:"Profile was not saved.");return false;}finally{setBusy("");}}} onRemove={()=>removePerson(person,access)} onReactivate={()=>reactivatePerson(person)} onCreateAccess={input=>createAccess(person,input)} onSaveAccess={saveAccess} onResetPin={resetPin}/> })}{resultCount===0&&<div className="row"><div><b>No people match this view.</b><p>{showInactive?"Try another search.":"Use Show inactive to view former staff."}</p></div></div>}</div>
   </section>
   <section className="card tool-side" id="add-person" tabIndex={-1}><div className="cardhead"><h3>Add person</h3><button type="button" className="btn back-to-list" onClick={()=>goToPlanningSection("staff-directory")}>Directory</button></div><form onSubmit={createPerson}><div className="field"><label>Name</label><input name="name" value={entry.fields.name??""} onChange={e=>entry.change("name",e.target.value)} required placeholder="Person name"/></div><div className="field"><label>Staff type</label><select name="staffType" value={entry.fields.staffType??""} onChange={e=>entry.change("staffType",e.target.value)}><option value="">Not recorded</option><option value="STAFF">Staff</option></select></div><div className="field"><label>Primary function</label><select name="primaryFunction" value={entry.fields.primaryFunction??"Front Desk"} onChange={e=>entry.change("primaryFunction",e.target.value)}>{functions.map(fn=><option key={fn}>{fn}</option>)}</select></div><div className="field"><label>Eligible functions</label><div className="token-list">{functions.map(fn=><label className="token" key={fn}><input name={`fn-${fn}`} type="checkbox" checked={entry.fields["fn-"+fn]==="true"} onChange={e=>entry.change("fn-"+fn,String(e.target.checked))}/> {fn}</label>)}</div></div><div className="field"><label>Phone</label><input name="phone" value={entry.fields.phone??""} onChange={e=>entry.change("phone",e.target.value)}/></div><div className="field"><label>Email</label><input name="email" value={entry.fields.email??""} onChange={e=>entry.change("email",e.target.value)} type="email"/></div><div className="field"><label>Availability</label><input name="availability" value={entry.fields.availability??""} onChange={e=>entry.change("availability",e.target.value)} placeholder="Known availability / constraints"/></div><div className="field"><label>Notes</label><textarea name="notes" value={entry.fields.notes??""} onChange={e=>entry.change("notes",e.target.value)}/></div><button className="btn primary" disabled={busy==="create-person"} type="submit">{busy==="create-person"?"Creating…":"Create person"}</button><p className="policy">Creating a Person does not consume an access code. A Person does <b>not</b> need a PIN/login unless they will use House OS directly.</p>{entry.error&&<p role="alert">{entry.error}</p>}</form></section>
   <PeopleIdentityReconciliation pendingUserCodeReleases={state.pendingUserCodeReleases} people={state.people} logins={accessRows} loaded={accessLoaded} canBind={Boolean(profile&&hasPermission(profile,"USER_EDIT"))} busy={busy!==""} onBind={bindExisting}/>
   <section className="card tool-full"><div className="rule"><strong>ONE HUMAN. ONE PERMANENT IDENTITY.</strong><br/><br/>Schedule, training, capabilities, assignments and work history refer to the Person. Authentication is optional. ACCESS CODES CAN BE REUSED ONLY AFTER SAFE RELEASE. Permanent Person/Auth IDs and historical attribution stay with the same human. Retired codes are never reused.</div></section>
  </div>
  </fieldset>
  </TimeClockAdmin>
 </div>;
}

function PersonCard({canManageVolunteers,hidden,person,access,accessLoaded,accessLoading,shifts,training,nextCode,busy,releaseCertified,releasePending,canRelease,canRestore,onRelease,onRestore,onSave,onRemove,onReactivate,onCreateAccess,onSaveAccess,onResetPin}:{canManageVolunteers:boolean;hidden:boolean;person:RosterPerson;access:AccessRow|undefined;accessLoaded:boolean;accessLoading:boolean;shifts:number;training:number;nextCode:string;busy:string;releaseCertified:boolean;releasePending:boolean;canRelease:boolean;canRestore:boolean;onRelease:()=>Promise<void>;onRestore:()=>Promise<void>;onSave:(patch:Partial<Omit<RosterPerson,"id">>,original?:Partial<RosterPerson>)=>Promise<boolean>;onRemove:()=>Promise<void>;onReactivate:()=>Promise<void>;onCreateAccess:(input:{userCode:string;pin:string;role:Position})=>Promise<void>;onSaveAccess:(row:AccessRow,input:{displayName:string;role:Position;active:boolean;mode:Mode;selected:Permission[];allProperties:boolean})=>Promise<void>;onResetPin:(row:AccessRow,pin:string)=>Promise<void>}){
 const edit=useStaffDraft("staff-profile:"+person.id),fields=edit.fields;
 const name=fields.name??person.name,primary=(fields.primary??person.primaryFunction) as ToolFunction;
 const staffType=(fields.staffType??person.staffType??"") as ""|"STAFF"|"VOLUNTEER";
 const eligible=fields.eligible!==undefined?functions.filter(fn=>fields.eligible.split("|").includes(fn)):person.functions;
 const phone=fields.phone??person.phone??"",email=fields.email??person.email??"",availability=fields.availability??person.availability??"",notes=fields.notes??person.notes??"",capabilities=fields.capabilities??functionCsv(person.capabilities);
 const change=(field:string,value:string)=>edit.update({[field]:value,original:edit.read().original||JSON.stringify({name:person.name,staffType:person.staffType,primaryFunction:person.primaryFunction,functions:person.functions,phone:person.phone,email:person.email,availability:person.availability,notes:person.notes,capabilities:person.capabilities})});
 const volunteer=person.staffType==='VOLUNTEER';
 const codeLabel=volunteer?(person.active?'PROFILE ONLY · NO LOGIN':'INACTIVE VOLUNTEER'):releasePending?"RELEASE INCOMPLETE · RECONCILIATION REQUIRED":!accessLoaded?accessLoading?"CHECKING CURRENT ACCESS":"CURRENT ACCESS UNAVAILABLE":access?.user.userCode?`CURRENT ACCESS CODE ${access.user.userCode}`:person.authUserId&&!access?"CURRENT ACCESS UNAVAILABLE":person.userCode?`NO CURRENT ACCESS CODE · ${releaseCertified?"CODE RELEASED FOR REUSE":"release not certified"} · LAST CODE ${person.userCode}`:"NO CURRENT ACCESS CODE";
 const saveProfile=async()=>{
  if(!fields.original)return;
  const original=JSON.parse(fields.original) as Partial<RosterPerson>;
  const values={name:name.trim(),staffType:staffType||undefined,primaryFunction:primary,functions:eligible.includes(primary)?eligible:[primary,...eligible],phone,email,availability,notes,capabilities:capabilities.split(",").map(v=>v.trim()).filter(Boolean)};
  const keys=Object.keys(fields).filter(key=>key!=="original").map(key=>key==="primary"?"primaryFunction":key==="eligible"?"functions":key);
  if(keys.includes("primaryFunction")&&!keys.includes("functions"))keys.push("functions");
  const patch=Object.fromEntries(keys.map(key=>[key,values[key as keyof typeof values]]));
  if(!volunteer&&staffType==='VOLUNTEER'){
   if(!person.active){window.alert('Reactivate this person before changing to Volunteer.');return}
   if(keys.some(k=>k!=='staffType')){window.alert('Save other edits separately before changing to Volunteer.');return}
   if(!window.confirm('Move '+person.name+' to Volunteers? Any attached login, PIN and current code will be disabled. Shifts and history stay in place.'))return;
   try{
    const response=await fetch(volunteerUrl+'/type',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:person.id,authUserId:person.authUserId||'',confirm:true})});
    const result=await response.json();
    if(!response.ok||!result.ok)throw Error(result.error||'Refresh and check the staff type.');
    edit.clear();window.location.assign(volunteerPage+'?id='+encodeURIComponent(person.id));return;
   }catch(error){window.alert(error instanceof Error?error.message:'Check the profile before retrying.');return}
  }
  if(await onSave(patch,original))edit.clear();
 };
 return <details className="criteria-item directory-person" hidden={hidden} open={false}><summary style={{cursor:"pointer"}}><b><StaffIdentity personId={person.id} name={person.name||person.id} surface="PEOPLE" version={person.photo}/></b> <span className={`tool-status ${person.active?"published":"archived"}`} style={{marginLeft:8}}>{person.active?"ACTIVE":"INACTIVE"}</span><span className="policy" style={{marginLeft:8}}>{codeLabel} {!volunteer&&personRoleText(!accessLoaded?undefined:!person.authUserId?{personId:person.id,role:null,state:"UNLINKED",customPermissions:false}:access?{personId:person.id,role:access.user.role,state:access.user.active?"LINKED":"SUSPENDED",customPermissions:Boolean(access.customPermissions)}:undefined)}</span>
    {!volunteer&&accessLoaded&&access&&access.user.displayName!==person.name&&<span className="person-function">Login · {access.user.displayName}</span>}
    <ClockProfile personId={person.id}/>
    <span className="person-function">Function: {person.primaryFunction} · {staffTypeText(person.staffType)}</span>
  </summary><div className="tool-grid" style={{marginTop:12}}>
  <nav className="person-shortcuts" aria-label={"Sections for "+person.name}>
    {volunteer?canManageVolunteers&&person.active&&<Link className="btn" href={volunteerPage+"?id="+encodeURIComponent(person.id)}>Edit volunteer profile</Link>:<button className="btn" type="button" onClick={()=>goToPlanningSection("login-"+person.id)}>Login &amp; permissions</button>}
    <button className="btn" type="button" onClick={()=>goToPlanningSection("roster-"+person.id)}>Roster &amp; training</button>
  </nav>
  {(!volunteer||canManageVolunteers)&&<section className="tool-half"><div className="cardhead"><h3>Profile + functions</h3>{edit.error&&<p role="status">{edit.error}</p>}<span>{volunteer?"PROFILE ONLY":person.userCode?`LAST CODE ${person.userCode}`:"NO ACCESS CODE"}</span></div><StaffPhotoEditor personId={person.id} name={person.name}/><div className="formgrid"><div><span className="eyebrow">Current access code / last snapshot</span><p><b>{codeLabel}</b></p></div><label><span className="eyebrow">Name</span><input value={name} onChange={e=>change("name",e.target.value)}/></label><label><span className="eyebrow">Staff type</span><select value={staffType} onChange={e=>change("staffType",e.target.value)}><option value="">Not recorded</option><option value="STAFF">Staff</option>{canManageVolunteers&&<option value="VOLUNTEER">Volunteer</option>}</select></label><label><span className="eyebrow">Primary function</span><select value={primary} onChange={e=>change("primary",e.target.value)}>{functions.map(fn=><option key={fn}>{fn}</option>)}</select></label><label><span className="eyebrow">Phone</span><input value={phone} onChange={e=>change("phone",e.target.value)}/></label><label><span className="eyebrow">Email</span><input value={email} onChange={e=>change("email",e.target.value)}/></label></div><div className="field"><label>Eligible functions</label><div className="token-list">{functions.map(fn=><label className="token" key={fn}><input type="checkbox" checked={eligible.includes(fn)} onChange={()=>change("eligible",(eligible.includes(fn)?eligible.filter(item=>item!==fn):[...eligible,fn]).join("|"))}/> {fn}</label>)}</div></div><div className="field"><label>Availability</label><input value={availability} onChange={e=>change("availability",e.target.value)}/></div><div className="field"><label>Capabilities · comma separated</label><input value={capabilities} onChange={e=>change("capabilities",e.target.value)}/></div><div className="field"><label>Notes</label><textarea value={notes} onChange={e=>change("notes",e.target.value)}/></div><p className="policy">{person.active?"Active staff member":"Inactive staff member"}. Saving the profile leaves this status unchanged.</p><div className="actions">{!person.active&&<button className="btn" disabled={busy!==""} onClick={()=>void onReactivate()}>Reactivate person</button>}<button className="btn primary" disabled={busy===`profile-${person.id}`} onClick={()=>void saveProfile()}>{busy===`profile-${person.id}`?"Saving...":"Save profile"}</button><button className="btn" disabled={busy===`remove-${person.id}`} onClick={()=>void onRemove()}>{busy===`remove-${person.id}`?"Removing…":"Delete / deactivate person"}</button></div><p className="policy">If this person has a login or work history, deactivation keeps their records and code. Otherwise they can be removed from the directory. Releasing a code is a separate action.</p></section>}
  <section tabIndex={-1} id={"roster-"+person.id} className="tool-half"><div className="cardhead"><h3>Roster + training</h3><span>SAME PERSON ID</span></div><div className="report-kpis"><div className="report-kpi"><b>{shifts}</b><span>recorded shifts</span></div><div className="report-kpi"><b>{training}</b><span>training records</span></div></div><div className="actions"><Link className="btn" href="/tools/schedule">Open roster</Link><Link className="btn" href="/tools/training">Open training</Link></div><p className="policy">Schedule and training reference this Person ID and preserve history if the Person becomes inactive.</p></section>
  {!volunteer&&<section tabIndex={-1} id={"login-"+person.id} className="tool-full"><div className="cardhead"><h3>House OS access</h3><span>{!accessLoaded?accessLoading?"LOADING ACCESS":"ACCESS UNAVAILABLE":access?"LOGIN ATTACHED":person.authUserId?"LOGIN UNAVAILABLE":"OPTIONAL"}</span></div>{!accessLoaded?<div><p className="policy" role="status">{accessLoading?"Checking existing House OS access. No available code is confirmed yet.":"House OS access could not be checked. No account changes are available until access information loads."}</p><button className="btn" disabled>{accessLoading?"Loading access…":"Access unavailable"}</button></div>:access?<AccessEditor key={`${access.user.id}-${access.user.active}-${access.user.userCode}`} personName={name.trim()||person.name} row={access} busy={busy} onSave={onSaveAccess} onResetPin={onResetPin}/>:person.authUserId?<p className="policy" role="status">Existing login unavailable. This Person already has a login binding; refresh the access information before making account changes.</p>:<EnableAccess personName={person.name} nextCode={nextCode} loading={accessLoading} disabled={!person.active} busy={busy===`access-${person.id}`} onCreate={onCreateAccess}/>}
   {access&&<PeopleAccessCodeRelease currentCode={access.user.userCode} lastCode={person.userCode} pending={releasePending} certified={releaseCertified} inactive={!person.active&&!access.user.active} canRelease={canRelease} busy={busy!==""} onRelease={()=>void onRelease()}/>}
   {access&&person.active&&!access.user.active&&canRestore&&<button className="btn" disabled={busy!==""||releasePending||(!access.user.userCode&&(!releaseCertified||!nextCode))} onClick={()=>void onRestore()}>Restore same-person access · USER {access.user.userCode||nextCode}</button>}
  </section>}
 </div></details>;
}

function EnableAccess({personName,nextCode,loading,disabled,busy,onCreate}:{personName:string;nextCode:string;loading:boolean;disabled:boolean;busy:boolean;onCreate:(input:{userCode:string;pin:string;role:Position})=>Promise<void>}){const [pin,setPin]=useState(""),[role,setRole]=useState<Position>("Reception");return <div><p className="policy"><b>{personName} has a permanent Person identity. {nextCode?`Enabling access creates a distinct login with available code ${nextCode}, this Person’s own PIN and the selected access role.`:'No eligible access code is currently available.'}</b></p><div className="formgrid"><div><span className="eyebrow">User code</span><p><b>{nextCode||"NO ELIGIBLE ACCESS CODE"}</b></p></div><label><span className="eyebrow">Access role</span><select value={role} onChange={e=>setRole(e.target.value as Position)}>{positions.filter(position=>position!=="Volunteer").map(position=><option key={position}>{position}</option>)}</select></label><label><span className="eyebrow">4-digit PIN</span><input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,"").slice(0,4))}/></label></div><button className="btn primary" disabled={loading||disabled||busy||nextCode.length!==2||nextCode==="00"||pin.length!==4} onClick={()=>void onCreate({userCode:nextCode,pin,role})}>{busy?"Enabling…":loading?"Loading access…":"Enable House OS access"}</button></div>}

function AccessEditor({personName,row,busy,onSave,onResetPin}:{personName:string;row:AccessRow;busy:string;onSave:(row:AccessRow,input:{displayName:string;role:Position;active:boolean;mode:Mode;selected:Permission[];allProperties:boolean})=>Promise<void>;onResetPin:(row:AccessRow,pin:string)=>Promise<void>}){const profile=row.profile,[role,setRole]=useState<Position>(row.user.role),[active,setActive]=useState(row.user.active),[pin,setPin]=useState("");const stored=row.deskAssignment;
 const initialMode:Mode=Array.isArray(stored)?"CUSTOM":stored??(profile?.mode==="USER"?(profile.permissions==="ALL"?"ALL":"CUSTOM"):"ROLE_DEFAULT");
 const [mode,setMode]=useState<Mode>(initialMode),[selected,setSelected]=useState<Permission[]>(()=>cleanPermissions(Array.isArray(stored)||stored==="ALL"?stored:profile?.permissions)),[allProperties,setAllProperties]=useState(profile?.properties==="ALL");const effectiveCount=mode==="ALL"?allPermissions.length:mode==="ROLE_DEFAULT"?cleanPermissions(rolePermissions[role]).length:selected.length;const changeRole=(next:Position)=>{setRole(next);if(mode==="ROLE_DEFAULT")setSelected(cleanPermissions(rolePermissions[next]))};const toggle=(permission:Permission)=>setSelected(selected.includes(permission)?selected.filter(item=>item!==permission):[...selected,permission]);const [permissionQuery,setPermissionQuery]=useState("");
 const find=directorySearch(permissionQuery);
 const groups=mode==="CUSTOM"?Object.entries(permissionGroups).map(([group,permissions])=>{
   const visible=permissions.filter(p=>find(group,labelFor(p),p));
   return {group,permissions,visible};
 }).filter(g=>g.visible.length):[];
 const searchActive=Boolean(permissionQuery.trim());
 if(stored===null)return <p role="alert">Saved Front Desk permissions unavailable. Reload before editing access.</p>;
 const limited=profile?.frontDeskOnly&&Array.isArray(stored)?stored.filter(p=>!hasPermission(profile,p)&&!(p==="STAFF_OVERVIEW_VIEW"&&profile.deskPersonalHandover)):[];
 return <div className="permission-editor">
  {profile?.frontDeskOnly&&<div className="policy" role="note">
   <b>Front Desk access</b> · This login is limited to Front Desk, guest care and maintenance reporting. Selecting an Overview permission does not open a separate dashboard.
   {profile.deskPersonalHandover&&<div>Personal handover is available inside Front Desk.</div>}
   {limited.length>0&&<div>Saved but unavailable in this role · {limited.map(labelFor).join(", ")}</div>}
  </div>}
  <div className="formgrid"><div><span className="eyebrow">Current access code</span><p><b>{row.user.userCode||"NO CURRENT ACCESS CODE"}</b></p></div><label><span className="eyebrow">Access role</span><select value={role} onChange={e=>changeRole(e.target.value as Position)}>{positions.filter(position=>position!=="Volunteer").map(position=><option key={position}>{position}</option>)}</select></label><label className="token"><input type="checkbox" disabled={!row.user.userCode} checked={active} onChange={e=>setActive(e.target.checked)}/> {active?"Login active":"Login suspended"}</label><label className="token"><input type="checkbox" checked={allProperties} onChange={e=>setAllProperties(e.target.checked)}/> Access all properties</label></div><div className="buttonrow"><button className={`btn ${mode==="ROLE_DEFAULT"?"primary":""}`} type="button" aria-pressed={mode==="ROLE_DEFAULT"} onClick={()=>{setPermissionQuery("");setMode("ROLE_DEFAULT")}}>Role default</button><button className={`btn ${mode==="CUSTOM"?"primary":""}`} type="button" aria-pressed={mode==="CUSTOM"} onClick={()=>{setPermissionQuery("");setMode("CUSTOM")}}>Custom permissions</button><button className={`btn ${mode==="ALL"?"primary":""}`} type="button" aria-pressed={mode==="ALL"} onClick={()=>{setPermissionQuery("");setMode("ALL")}}>Full access</button></div><p className="policy">{mode==="ROLE_DEFAULT"?"Uses the permissions for the selected role.":mode==="ALL"?"Full access gives every permission within the selected property scope.":"Choose permissions by group. Searching does not change the selection."}</p>
  {mode==="CUSTOM"&&<>
    <div className="directory-filters"><label>Find a permission<input type="search" value={permissionQuery} onChange={e=>setPermissionQuery(e.target.value)} placeholder="Search groups or permissions"/></label>
      {searchActive&&<button type="button" className="btn" onClick={()=>setPermissionQuery("")}>Clear search</button>}
    </div>
    {!groups.length&&<p role="status">No matching permissions.</p>}
    <div className="permission-groups">{groups.map(({group,permissions,visible})=>
      <details className="consequence" key={group} open={searchActive}>
        <summary><b>{group}</b> <span>{permissions.filter(permission=>selected.includes(permission)).length}/{permissions.length} in group</span></summary>
        <div className="criteria-list">{visible.map(permission=>
          <label className="criteria-item" key={permission}><input type="checkbox" checked={selected.includes(permission)} onChange={()=>toggle(permission)}/> {labelFor(permission)}</label>
        )}</div>
      </details>)}</div>
  </>}
  <p className="policy">{allProperties?"All properties":"Apapacho only"} · {effectiveCount} permissions in this selection</p><div className="buttonrow"><button className="btn primary" disabled={busy===`save-${row.user.id}`} onClick={()=>void onSave(row,{displayName:personName,role,active,mode,selected,allProperties})}>{busy===`save-${row.user.id}`?"Saving…":"Save access"}</button></div>
  <div className="buttonrow pin-block"><b>Reset login PIN</b><input aria-label="New PIN" value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,"").slice(0,4))} type="password" inputMode="numeric" maxLength={4} placeholder="New PIN" style={{maxWidth:120}}/><button className="btn" disabled={busy===`pin-${row.user.id}`||pin.length!==4} onClick={()=>void onResetPin(row,pin).then(()=>setPin(""))}>{busy===`pin-${row.user.id}`?"Resetting…":"Reset PIN"}</button></div></div>}
