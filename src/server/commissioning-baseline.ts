import type {Requirement} from '@/domain/requirement';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import {COMMISSIONING_SCOPE,COMMISSIONING_PROPERTY} from '@/domain/commissioning-reset';
import {getSharedDocument,storageMode} from './house-store';
import {readCommissioningBaselineProof} from './binding-store';
import {ownerReadPhase} from './owner-attention-read-diagnostic';

// Preserve microseconds for read-consistency checks. This timestamp is NOT the
// semantic retirement version; the database compares facts, work and audit IDs.
export function baselineReadStamp(value:string|null|undefined){
 if(value==null)return null;
 const m=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00(?::?00)?)$/.exec(value);
 return m?`${m[1]}T${m[2]}.${(m[3]||'').padEnd(6,'0')}Z`:undefined;
}
export async function commissioningBaselineRetiredIds(rows:Requirement[],controls:Record<string,RequirementLifecycleControl>){
 const previousPhase=ownerReadPhase('BASELINE_RPC');
 // The released managed RPC already reads, validates and classifies the saved
 // baseline in its own snapshot, including an absent baseline. Downloading the
 // entire history here adds a serial read but supplies no fact to classification.
 // Keep SQLite's existing pre-install behavior; never hide a managed RPC failure.
 if(storageMode()!=='supabase'){
  const doc=await getSharedDocument(COMMISSIONING_SCOPE);
  if(!doc?.state||!Object.prototype.hasOwnProperty.call(doc.state,'baseline')){if(previousPhase)ownerReadPhase(previousPhase);return new Set<string>();}
 }
 const proof=await readCommissioningBaselineProof();
 ownerReadPhase('BASELINE_SHAPE');
 if(proof?.schemaVersion!==1||proof.propertyId!==COMMISSIONING_PROPERTY||!Array.isArray(proof.proofs)||proof.proofs.length>10000)throw Error('Canonical baseline proof is unavailable.');
 const current=new Map(rows.map(row=>[row.id,row])),retired=new Set<string>();
 ownerReadPhase('BASELINE_VERSION');
 for(const item of proof.proofs){const row=current.get(item.id);if(!row)continue;
  const stamp=baselineReadStamp(row.updatedAt),confirmed=baselineReadStamp(item.updatedAt);
  const control=baselineReadStamp(controls[row.id]?.updatedAt),controlProof=baselineReadStamp(item.controlUpdatedAt);
  if(!stamp||!confirmed||stamp!==confirmed||control===undefined||controlProof===undefined||control!==controlProof)throw Error('Requirement or baseline changed during read. Re-read canonical work.');
  retired.add(row.id);
 }
 if(previousPhase)ownerReadPhase(previousPhase);return retired;
}
