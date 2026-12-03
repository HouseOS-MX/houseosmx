import {isDeepStrictEqual} from 'node:util';

type Row=Record<string,unknown>;
const object=(value:unknown):value is Row=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const records=(value:unknown):value is Row[]=>Array.isArray(value)&&value.every(row=>object(row)&&typeof row.id==='string'&&row.id.length>0)&&new Set(value.map(row=>row.id)).size===value.length;

/** Server-prepared state only. The canonical audit remains in PostgreSQL under
 * the original House lock/CAS. No arbitrary omission becomes deletion. */
export function retainedHouseAuditTransport(before:unknown,next:unknown,expectedRevision:number,updatedBy:string){
 if(!object(before)||!object(next)||expectedRevision<1||before.operatingDate!==next.operatingDate){
  return null;
 }
 const prior=before.auditTrail;
 const after=next.auditTrail;
 if(!records(prior)||!records(after)||after.length<prior.length)return null;
 const start=prior.length?after.findIndex(row=>row.id===prior[0].id):0;
 if(start<0||!isDeepStrictEqual(after.slice(start,start+prior.length),prior))return null;
 const prefix=after.slice(0,start);
 const suffix=after.slice(start+prior.length);
 const {auditTrail:_,developmentTaskArchive:__,cleaningObstructions:___,...state}=next;
 const body=JSON.stringify({p_state:state,p_audit_additions:{prefix,suffix},p_expected_revision:expectedRevision,p_updated_by:updatedBy});
 // Select before sending; never fall back to another write after dispatch.
 if(Buffer.byteLength(body)>2_000_000||Buffer.byteLength(JSON.stringify(prior))<131_072)return null;
 return{body,auditTrail:structuredClone(after)};
}

/** The trusted RPC emits this proof only after its complete returned audit
 * equals the reconstructed submission at the committed revision. */
export function restoreRetainedHouseAudit(value:unknown,auditTrail:Row[],expectedRevision:number){
 if(!object(value)||value.retainedAudit!==true)return value;
 const document=value.document;
 if(value.ok!==true||!object(document)||document.scope!=='house'||document.revision!==expectedRevision+1||!object(document.state)||'auditTrail' in document.state){
  throw Error('House save confirmation is incomplete. Check saved state before trying again.');
 }
 const {retainedAudit:_,...result}=value;
 return{...result,document:{...document,state:{...document.state,auditTrail}}};
}
