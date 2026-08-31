"use client";
import {FormEvent,useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useAccessSession,type SessionUser} from "@/components/AccessGate";
import type {UiRole} from "@/domain/types";
const roles:UiRole[]=["General Manager","Owner","Reception","Cleaning","Bar","Bar Manager","Night Staff","Maintenance","Volunteer"];
type Health={ok:boolean;storage:{mode:"sqlite"|"supabase";managed:boolean;latencyMs:number;ok:boolean};deployment:string};
export default function TeamAccessPage(){
  const {user}=useAccessSession();const [users,setUsers]=useState<SessionUser[]>([]);const [message,setMessage]=useState("");const [health,setHealth]=useState<Health|null>(null);
  const load=async()=>{const response=await fetch("/api/auth/users",{cache:"no-store"});if(response.ok)setUsers((await response.json()).users||[])};
  const loadHealth=async()=>{try{const response=await fetch("/api/health",{cache:"no-store"});setHealth(await response.json())}catch{setHealth(null)}};
  useEffect(()=>{void load();void loadHealth()},[]);
  const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();setMessage("");const fd=new FormData(e.currentTarget);const response=await fetch("/api/auth/users",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({displayName:String(fd.get("name")||""),role:String(fd.get("role")||"Reception"),pin:String(fd.get("pin")||"")})});const data=await response.json();if(!response.ok){setMessage(data.error||"Could not create user.");return;}e.currentTarget.reset();setMessage(`${data.user.displayName} can now sign in.`);await load()};
  const canManage=["General Manager","Owner"].includes(user.role);
  const storageLabel=health?.storage.managed?"MANAGED POSTGRES":"LOCAL SQLITE";
  return <div className="page tools-page"><PageHeader eyebrow="House OS / identity + access" title="Team access" right={<>named identity · personal PIN · server session<br/>current user: {user.displayName} · {user.role}</>}/><ToolsNav/><div className="tools-workspace">
    <section className="card"><div className="cardhead"><h3>Authenticated users</h3><span>{users.length} active</span></div><table className="table"><thead><tr><th>Person</th><th>Role</th><th>Access</th></tr></thead><tbody>{users.map(row=><tr key={row.id}><td><b>{row.displayName}</b></td><td>{row.role}</td><td><span className="tool-status published">ACTIVE</span></td></tr>)}</tbody></table><p className="policy">PINs are never returned to the browser. House OS stores salted PIN hashes and an HTTP-only session token on the server.</p></section>
    <section className="card"><div className="cardhead"><h3>Create team login</h3><span>management only</span></div>{canManage?<form onSubmit={submit}><div className="field"><label>Name</label><input name="name" required placeholder="Jair"/></div><div className="formgrid"><div className="field"><label>Role</label><select name="role" defaultValue="Reception">{roles.map(role=><option key={role}>{role}</option>)}</select></div><div className="field"><label>4-digit PIN</label><input name="pin" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="••••"/></div></div><button className="btn primary" type="submit">Create login</button>{message&&<p className="policy" style={{marginTop:10}}>{message}</p>}</form>:<p className="policy">Your current role cannot create House OS users.</p>}</section>
    <section className="card"><div className="cardhead"><h3>Infrastructure state</h3><span>Batch 4 · {storageLabel}</span></div><p className="policy"><b>Identity:</b> server-authenticated named sessions.<br/><b>Shared state:</b> House + Tools snapshots are synchronized between authenticated clients with revision conflict control.<br/><b>Storage:</b> {health?`${health.storage.mode} · ${health.storage.ok?"healthy":"unavailable"} · ${health.storage.latencyMs} ms`:"checking…"}<br/><b>Deployment:</b> {health?.deployment||"checking…"}<br/><br/>{health?.storage.managed?"This House OS instance is using the managed production database.":"This machine is using the local SQLite fallback. Batch 4 can switch the same storage contract to managed PostgreSQL by adding the production Supabase server credentials."}</p></section>
  </div></div>;
}
