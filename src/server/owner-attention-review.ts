import {OWNER_ATTENTION_PROPERTY,validOwnerAttentionVersion,type OwnerAttentionItem,type OwnerAttentionList,type OwnerAttentionVersion} from '@/domain/owner-attention-review';
import {summarizeOverviewRequirements} from '@/domain/overview-house-condition';
import {evaluateRequirementEscalation} from './requirement-engine';
import {operatingDateFor} from '@/domain/operating-day';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {normalizeRoomMoveLedger,roomMovesForOperatingDate} from '@/domain/room-move';
import {cloudbedsWorkScope} from '@/domain/cloudbeds-work';
import type {RuntimeState} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {readSharedDocumentFields,getSharedDocumentsRaw} from './house-store';
import {readCanonicalData} from './canonical-data';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {buildCloudbedsOperationsQueue} from './cloudbeds-operations';
import {listAllRequirements,readOwnerAttentionVersions} from './binding-store';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS} from './live-source-policy';
import {ownerReadAttempt,ownerReadPhase} from './owner-attention-read-diagnostic';

export type OwnerAttentionProofRow=OwnerAttentionVersion&{qualification:string;archived:boolean;contextHash:string};
export type OwnerAttentionSnapshot={rows:OwnerAttentionProofRow[];sourceValid:boolean;operatingDate:string;sourceAsOf:string|null;selectionDigest:string;snapshotHash:string};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const instant=(s:string)=>{const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00(?::?00)?)$/.exec(s);return m?m[1]+'.'+(m[2]||'').padEnd(6,'0')+'Z':null;};
class OwnerAttentionReadChangedError extends Error{}
/** Only explicit Owner list reads call this. Raw projections avoid the House
 * rollover writer; every source passed to the classifier is already saved. */
export async function loadOwnerAttentionReview(actorId:string):Promise<OwnerAttentionList>{
 try{return await readSavedOwnerAttentionReview(actorId,1);}catch(error){
  if(!(error instanceof OwnerAttentionReadChangedError))throw error;
  console.info(JSON.stringify({event:'owner_attention_read_changed',attempt:1}));
  // A normal source/Requirement commit may land between the saved read and its
  // exact proof. Discard the entire attempt; never reuse its rows or clocks.
  // This is one read-only rebuild, not a retry of preview or archival writes.
  return readSavedOwnerAttentionReview(actorId,2);
 }
}
async function readSavedOwnerAttentionReview(actorId:string,attempt:1|2):Promise<OwnerAttentionList>{
 ownerReadAttempt(attempt);ownerReadPhase('SAVED_INPUTS');
 const date=operatingDateFor(),at=new Date(),[houseDoc,toolsDoc,docs,saved,requirements]=await Promise.all([
  readSharedDocumentFields('house',['operatingDate','rooms','roomControls','tasks','guestCases']),
  readSharedDocumentFields('tools',['standards','maintenanceTickets']),
  getSharedDocumentsRaw(['requirement-lifecycle-v1','cloudbeds-room-move-ledger-v1',lateCheckoutScope(date),cloudbedsWorkScope(date)]),
  readCanonicalData<CloudbedsTodaySnapshot>('pms-today',OWNER_ATTENTION_PROPERTY),listAllRequirements({propertyId:OWNER_ATTENTION_PROPERTY,activeOnly:true}),
 ]);
 const house=houseDoc?.state,tools=toolsDoc?.state,life=docs.get('requirement-lifecycle-v1')?.state;
 if(!object(house)||house.operatingDate!==date||!object(house.rooms)||!Array.isArray(house.tasks)||!Array.isArray(house.guestCases)||!object(tools)||!Array.isArray(tools.standards)||!Array.isArray(tools.maintenanceTickets)||!object(life)||!object(life.controls))throw Error('Canonical review coverage is unavailable.');
 const age=saved?at.getTime()-Date.parse(saved.sync.syncedAt):Infinity,originalAge=saved?at.getTime()-Date.parse(saved.data.asOf):Infinity;
 const retained=saved&&saved.sync.domain==='pms-today'&&saved.sync.source==='CLOUDBEDS_PMS'&&saved.sync.scope==='canonical:'+OWNER_ATTENTION_PROPERTY+':pms-today'
  &&saved.sync.serviceDate===date&&saved.data.ok===true&&saved.data.property.id===OWNER_ATTENTION_PROPERTY&&saved.data.date===date&&Array.isArray(saved.data.housekeeping)
  &&Number.isFinite(Date.parse(saved.data.asOf))&&Date.parse(saved.data.asOf)<=Date.parse(saved.sync.syncedAt)&&age>=0&&age<=LIVE_RETAIN_MS&&originalAge>=0&&originalAge<=LIVE_RETAIN_MS?saved:null;
 const sourceCurrent=Boolean(retained&&age<=30_000&&originalAge<=30_000),planningCurrent=Boolean(retained&&age<=LIVE_REFRESH_MS&&originalAge<=LIVE_REFRESH_MS);
 const queue=retained&&docs.has('cloudbeds-room-move-ledger-v1')?buildCloudbedsOperationsQueue(retained.data,{lateCheckoutState:docs.get(lateCheckoutScope(date))?.state,
  roomMoves:roomMovesForOperatingDate(normalizeRoomMoveLedger(docs.get('cloudbeds-room-move-ledger-v1')?.state),date),sourceConfirmation:{at:retained.sync.syncedAt,current:planningCurrent},at}):null;
 if(queue)queue.sourceFreshness=sourceCurrent?'LIVE':'STALE';
 ownerReadPhase('POPULATION_OTHER');
 const population=await getCurrentRequirementPopulation({requirements,runtime:house as Partial<RuntimeState>,tools:tools as Partial<ToolsState>,controls:life.controls as Record<string,RequirementLifecycleControl>,queue,
  today:retained?{...retained,sync:{...retained.sync,freshness:sourceCurrent?'LIVE':'STALE'}}:null,workDocument:docs.get(cloudbedsWorkScope(date))??null});
 const allowedSources=new Set(['CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST']);
 const current=population.decisions.filter(d=>['CURRENT','UNCERTAIN'].includes(d.disposition)&&allowedSources.has(d.requirement.source)&&summarizeOverviewRequirements([{priority:d.requirement.priority,status:d.requirement.status,policySource:d.requirement.policy.source,
  escalated:evaluateRequirementEscalation(d.requirement).level!=='NONE',overdue:false}]).atRisk>0);
 const ended=population.decisions.filter(d=>d.disposition==='HISTORICAL'&&d.category==='STAYOVER'&&d.reasonCode!=='COMMISSIONING_BASELINE').slice(0,100);
 const chosen=[...current,...ended].slice(0,1000),raw=new Map(population.retainedRequirements.map(r=>[r.id,r])),proofs=new Map<string,OwnerAttentionProofRow>(),provenSource=new Set<string>();
 for(let n=0;n<chosen.length;n+=80){ownerReadPhase('VERSIONS_RPC');const ids=chosen.slice(n,n+80).map(d=>d.requirement.id),snapshot=await readOwnerAttentionVersions(actorId,OWNER_ATTENTION_PROPERTY,ids);
  ownerReadPhase('PROOF_ENVELOPE');
  if(!snapshot||typeof snapshot.sourceValid!=='boolean')throw Error('Canonical version/source proof is unavailable or changed during review.');
  ownerReadPhase('PROOF_DATE');
  if(typeof snapshot.operatingDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.operatingDate)||!Number.isFinite(Date.parse(snapshot.operatingDate))||new Date(snapshot.operatingDate).toISOString().slice(0,10)!==snapshot.operatingDate)throw Error('Canonical version/source proof is unavailable or changed during review.');
  ownerReadPhase('PROOF_SOURCE_CLOCK');
  if(snapshot.sourceAsOf!==null&&typeof snapshot.sourceAsOf!=='string')throw Error('Canonical version/source proof is unavailable or changed during review.');
  ownerReadPhase('PROOF_ROWS');
  if(!Array.isArray(snapshot.rows)||snapshot.rows.length!==ids.length||new Set(snapshot.rows.map(r=>r.id)).size!==ids.length)throw Error('Canonical version/source proof is unavailable or changed during review.');
  // Validate every row before classifying a mismatch as a retryable read change.
  // Malformed/foreign/missing evidence must never turn into a fresh attempt.
  for(const proof of snapshot.rows){const original=raw.get(proof.id);
   ownerReadPhase('PROOF_ROW_ID');if(!ids.includes(proof.id))throw Error('Canonical versions are unavailable during review. Reload the saved list.');
   ownerReadPhase('PROOF_ROW_VERSION');if(!validOwnerAttentionVersion(proof))throw Error('Canonical versions are unavailable during review. Reload the saved list.');
   ownerReadPhase('PROOF_ORIGINAL');if(!original||!instant(original.updatedAt))throw Error('Canonical versions are unavailable during review. Reload the saved list.');
   ownerReadPhase('PROOF_ROW_CONTEXT');if(typeof proof.qualification!=='string'||typeof proof.archived!=='boolean'||!(/^[0-9a-f]{32}$/).test(proof.contextHash))throw Error('Canonical versions are unavailable during review. Reload the saved list.');
  }
  const originalAsOf=saved?.data.asOf??null,sourceChanged=snapshot.sourceAsOf!==originalAsOf;
  ownerReadPhase('PROOF_SOURCE_CLOCK');
  if(sourceChanged&&(!snapshot.sourceAsOf||!originalAsOf||!instant(snapshot.sourceAsOf)||!instant(originalAsOf)||!Number.isFinite(Date.parse(snapshot.sourceAsOf))||!Number.isFinite(Date.parse(originalAsOf))))throw Error('Canonical source proof is unavailable during review.');
  if(snapshot.operatingDate!==date||sourceChanged||snapshot.rows.some(proof=>instant(raw.get(proof.id)!.updatedAt)!==proof.updatedAt)){ownerReadPhase('READ_CHANGED_SECOND');throw new OwnerAttentionReadChangedError('Canonical source or versions changed during review. Reload the saved list.');}
  for(const proof of snapshot.rows){proofs.set(proof.id,proof);if(snapshot.sourceValid&&planningCurrent)provenSource.add(proof.id);}
 }
 ownerReadPhase('OUTPUT_SHAPE');
 const items:OwnerAttentionItem[]=chosen.map(d=>{const row=d.requirement,proof=proofs.get(row.id)!;const endedRow=d.disposition==='HISTORICAL',eligible=endedRow&&provenSource.has(row.id)&&proof.qualification==='PROVEN_ENDED'&&!proof.archived;
  return{id:proof.id,updatedAt:proof.updatedAt,rowHash:proof.rowHash,title:row.requiredOutcome,category:d.category,ownerFunction:row.ownerFunction,status:row.status,priority:row.priority,
   reviewState:!endedRow?'CURRENT_PROTECTED':proof.archived?'ARCHIVED_ENDED':eligible?'ENDED_ELIGIBLE':'ENDED_PROTECTED',eligible,
   qualification:!endedRow?d.reason+' Current or uncertain work cannot be dismissed here.':proof.archived?'This exact ended version already has an administrative receipt; original work remains.':eligible?d.reason+' Source-proven ended daily window; completion remains unverified.':d.reason+' Protected: '+proof.qualification.toLowerCase().replaceAll('_',' ')+'.'};
 });
 return{propertyId:OWNER_ATTENTION_PROPERTY,operatingDate:date,observedAt:new Date().toISOString(),sourceAsOf:saved?.data.asOf??null,sourceState:sourceCurrent?'CURRENT':retained?'LAST_CONFIRMED':'UNAVAILABLE',
  populationComplete:sourceCurrent&&population.sourceEstablished&&chosen.length===current.length+ended.length&&population.decisions.filter(d=>d.disposition==='HISTORICAL'&&d.category==='STAYOVER'&&d.reasonCode!=='COMMISSIONING_BASELINE').length<=100,items};
}
