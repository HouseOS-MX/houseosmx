import {staffPatchInstalled} from './staff-save-patch';
import {appendStaffLedger} from './house-store';
import {randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {currentHumanAttribution,isSystemAuthor} from './human-attribution-context';

export type SystemAuditEntry={
  id:string;
  occurredAt:string;
  actor:string;
  actorName?:string;
  actorUserId?:string;
  actorPersonId?:string;
  actorUserCode?:string;
  actorRole?:string;
  targetUserId?:string;
  targetPersonId?:string;
  action:string;
  scope:string;
  target:string;
  changedKeys:string[];
  source:"HOUSE_OS"|"SYSTEM";
  beforeRevision:number|null;
  afterRevision:number|null;
  note?:string;
  /** Non-secret immutable lifecycle evidence. Never contains PIN material. */
  details?:Record<string,unknown>;
};
type AuditState={entries:SystemAuditEntry[]};
const normalize=(value:unknown):AuditState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{entries:[]};const row=value as Record<string,unknown>;return{entries:Array.isArray(row.entries)?row.entries as SystemAuditEntry[]:[]};};

export function changedTopLevelKeys(before:unknown,after:unknown){
  const a=before&&typeof before==="object"&&!Array.isArray(before)?before as Record<string,unknown>:{};
  const b=after&&typeof after==="object"&&!Array.isArray(after)?after as Record<string,unknown>:{};
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);const changed:string[]=[];
  for(const key of keys){if(JSON.stringify(a[key])!==JSON.stringify(b[key]))changed.push(key);}
  return changed.sort();
}

export async function appendAuditLedger(input:Omit<SystemAuditEntry,"id"|"occurredAt">){
  const identity=input.source==='SYSTEM'||isSystemAuthor(input.actor)?undefined:await currentHumanAttribution();
  const entry:SystemAuditEntry={id:randomUUID(),occurredAt:new Date().toISOString(),...input,...identity};
  if(staffPatchInstalled()&&await appendStaffLedger(entry))return entry;
  for(let attempt=0;attempt<4;attempt++){
    const doc=await getSharedDocument("audit-ledger");const state=normalize(doc?.state);const entries=[entry,...state.entries];const next={entries:staffPatchInstalled()?entries:entries.slice(0,2000)};const saved=await saveSharedDocument("audit-ledger",next,doc?.revision||0,"SYSTEM · audit ledger");if(saved.ok)return entry;
  }
  throw new Error("Audit ledger changed concurrently and could not be appended.");
}

export async function readAuditLedger(limit=250){const doc=await getSharedDocument("audit-ledger");return{ok:true,revision:doc?.revision||0,updatedAt:doc?.updatedAt||null,entries:normalize(doc?.state).entries.slice(0,Math.max(1,Math.min(1000,limit)))};}
