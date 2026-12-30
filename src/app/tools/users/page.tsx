"use client";

import Link from "next/link";
import {useEffect, useState} from "react";
import {allPermissions, hasPermission, permissionLabels, type Permission, type AccessProfile} from "@/config/access/permissions";
import {directorySearch} from "@/domain/directory-search";
import {validAccessCode} from "@/domain/user-code-policy";
import css from "./users.module.css";

type Account = {
  user: {id:string; displayName:string; userCode:string; role:string; active:boolean};
  person: {displayName:string} | null;
  profile: AccessProfile | null;
  limited?: Permission[];
};

function isAccount(row:Account) {
  const {user,person,profile}=row;
  return !!user?.id && typeof user.displayName==="string" && typeof user.role==="string"
    && typeof user.active==="boolean" && typeof user.userCode==="string"
    && (person===null || typeof person?.displayName==="string")
    && (profile===null || (profile?.permissions==="ALL" || Array.isArray(profile?.permissions))
      && (profile.properties==="ALL" || Array.isArray(profile.properties)));
}

function Login({account}:{account:Account}) {
  const {user,person,profile,limited}=account;
  const full=profile?.permissions==="ALL";
  const code=validAccessCode(user.userCode)?user.userCode:"";
  return <details className={css.account}>
    <summary>
      <span className={css.code}>{code||"—"}</span>
      <span className={css.identity}>
        <strong>{user.displayName}</strong>
        <span>{user.role}{full?" · Full access":""}{!person?" · Standalone login":""}</span>
      </span>
      <span className={user.active?css.active:css.suspended}>{user.active?"Active":"Suspended"}</span>
    </summary>
    <div className={css.info}>
      <strong>{code?"Login code "+code:"No current code"}</strong>
      <span>{person?"Staff profile · "+person.displayName:"No linked staff profile"}</span>
      {!profile?<span>Permissions unavailable</span>:<>
        <span>{profile.properties==="ALL"?"All properties":profile.properties.includes("8335835769864192")?"Apapacho":"No Apapacho access"}</span>
        {profile.frontDeskOnly&&<>
          <strong>Current Front Desk access</strong>
          {profile.deskPersonalHandover&&<span>Personal handover · Front Desk → Your handover</span>}
        </>}
        {profile.permissions==="ALL"?<span>Full access</span>:profile.permissions.length?
          <ul>{profile.permissions.map(p=><li key={p}>{permissionLabels[p]||p.replaceAll("_"," ")}</li>)}</ul>:
          <span>No permissions</span>}
        {!!limited?.length&&<div role="note">
          <strong>Saved but limited by the Front Desk role</strong>
          <ul>{limited.map(p=><li key={p}>{permissionLabels[p]||p.replaceAll("_"," ")}</li>)}</ul>
        </div>}
      </>}
      {person&&code&&<Link className="btn" href={"/tools/people#login="+code}>Open in Staff setup</Link>}
    </div>
  </details>;
}

export default function Users() {
  const [accounts,setAccounts]=useState<Account[]|null>(null);
  const [error,setError]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("ALL");
  useEffect(()=>{
    function readLink(){
      const code=window.location.hash?.match(/^#login=(\d{2})$/)?.[1];
      if(validAccessCode(code)){setQuery(code);setFilter("ALL");}
    }
    readLink();
    window.addEventListener?.("hashchange",readLink);
    return ()=>window.removeEventListener?.("hashchange",readLink);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load(){
      try {
        const response=await fetch("/api/auth/users",{cache:"no-store",signal});
        if(!response.ok)throw Error();
        const {users,assignments}=await response.json();
        if(!Array.isArray(users)||!users.every(isAccount))throw Error();
        if(!signal.aborted)setAccounts(users.map((row:Account)=>{
          const profile=row.profile, saved=assignments?.[row.user.id]?.permissions;
          const limited=profile?.frontDeskOnly&&Array.isArray(saved)
            ?allPermissions.filter(p=>saved.includes(p)&&!hasPermission(profile,p)&&!(p==="STAFF_OVERVIEW_VIEW"&&profile.deskPersonalHandover))
            :[];
          return {...row,limited};
        }));
      } catch {
        if(!signal.aborted)setError(true);
      }
    }
    void load();
    return ()=>controller.abort();
  },[attempt]);

  // A login is an account even if it has no roster record or current code.
  const matches=directorySearch(query);
  const term=query.trim().toLowerCase();
  const exact=({user}:Account)=>Number(!!term&&(user.displayName.toLowerCase()===term||user.userCode===term));
  const results=accounts?.filter(({user,person})=>
    (filter==="ALL" || filter===(user.active?"ACTIVE":"SUSPENDED") || (filter==="STANDALONE"&&!person))
    && (validAccessCode(term)?user.userCode===term:matches(user.displayName,user.userCode,user.role,person?.displayName))
  ).sort((a,b)=>exact(b)-exact(a) || Number(b.user.active)-Number(a.user.active)
    || Number(!!a.person)-Number(!!b.person) || a.user.displayName.localeCompare(b.user.displayName));

  return <div className={"page "+css.directory}>
    <div className={css.heading}>
      <h1>Users + permissions</h1>
      <Link href="/tools/people" className="btn">Staff setup</Link>
    </div>
    <section className="card" aria-label="Login directory">
      <div className={css.search}>
        <label>Find a login<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, code or role"/></label>
        <label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="ALL">All logins</option>
          <option value="ACTIVE">Active</option>
          <option value="STANDALONE">Standalone logins</option>
          <option value="SUSPENDED">Suspended</option>
        </select></label>
      </div>
      {error?<div role="alert">Logins unavailable. <button className="btn" onClick={()=>{setError(false);setAttempt(n=>n+1)}}>Try again</button></div>:
        !results?<p role="status">Loading logins…</p>:<>
          <div className={css.count}>
            <span role="status">{results.length===0?"No matching logins":results.length+" login"+(results.length===1?"":"s")}</span>
            {(query||filter!=="ALL")&&<button type="button" onClick={()=>{setQuery("");setFilter("ALL")}}>Clear filters</button>}
          </div>
          {results.map(account=><Login key={account.user.id} account={account}/>)}
        </>}
    </section>
  </div>;
}
