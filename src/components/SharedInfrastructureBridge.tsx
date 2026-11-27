"use client";
import Link from "next/link";
import {useAccessSession} from "@/components/AccessGate";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import styles from './SharedInfrastructureBridge.module.css';

export function SharedInfrastructureBridge(){
  const {user,logout,profile}=useAccessSession();const {sync:houseSync}=useHouseRuntime();const {sync:toolsSync}=useToolsRuntime();
  const houseLabel=houseSync.status==="SYNCED"?"HOUSE SHARED":houseSync.pendingOffline?`HOUSE ${houseSync.status} · QUEUED`:`HOUSE ${houseSync.status}`;
  const toolsLabel=toolsSync.status==="SYNCED"?"TOOLS SHARED":toolsSync.pendingOffline?`TOOLS ${toolsSync.status} · QUEUED`:`TOOLS ${toolsSync.status}`;
  const feedback=[houseSync,toolsSync].filter(sync=>sync.message&&/^(Changes were not saved:|Save outcome is unconfirmed:|House save is unconfirmed[.:]|Tools save is unconfirmed[.:])/.test(sync.message));
  return <><div style={{position:"fixed",right:14,bottom:14,zIndex:120,display:"flex",gap:6,alignItems:"center",fontSize:10}}>
    <span className={`tool-status ${houseSync.status==="SYNCED"?"published":houseSync.status==="CONFLICT"?"draft":""}`} title={houseSync.updatedBy?`House revision ${houseSync.revision} · ${houseSync.updatedBy}`:`House revision ${houseSync.revision}`}>{user.displayName} · {houseLabel}</span>
    <span className={`tool-status ${toolsSync.status==="SYNCED"?"published":toolsSync.status==="CONFLICT"?"draft":""}`} title={toolsSync.updatedBy?`Tools revision ${toolsSync.revision} · ${toolsSync.updatedBy}`:`Tools revision ${toolsSync.revision}`}>{toolsLabel}</span>
    {canAccessProductionPath(profile,'/tools/users')&&<Link className="btn" href="/tools/users" style={{padding:"6px 9px",fontSize:10}}>User access</Link>}
    <button className="btn" style={{padding:"6px 9px",fontSize:10}} onClick={()=>void logout()}>Logout</button>
  </div>{feedback.length>0&&<div className={styles.feedback} aria-label="Shared save feedback">{feedback.map((sync,index)=><span key={index} role="alert">{sync.message}</span>)}</div>}</>;
}
