import {describe,it,expect} from 'vitest';
import {classifyLegacyVerificationDebt,type LegacyVerificationEvidence} from '@/domain/legacy-verification-debt';
const clear=():LegacyVerificationEvidence=>({sourceRef:'SYNTHETIC-LEGACY',sourceTerminal:true,activity:'INACTIVE',obligations:'CLEAR',missingEvidence:'HISTORICAL_ONLY',standardProtection:'NOT_CURRENT',provenance:{activity:'canonical:stay-closed',obligations:'canonical:obligations-cleared',missingEvidence:'canonical:historical-review',standardProtection:'canonical:standard-assessment'}});
describe('legacy verification debt is evidence-gated readiness, never verification',()=>{
 it('permits only fully evidenced historical treatment without changing source',()=>{const e=clear(),before=JSON.stringify(e);expect(classifyLegacyVerificationDebt(e).treatment).toBe('HISTORICAL_UNVERIFIED');expect(JSON.stringify(e)).toBe(before);expect(classifyLegacyVerificationDebt(e)).not.toHaveProperty('status');});
 it('does not exempt a nonterminal source',()=>expect(classifyLegacyVerificationDebt({...clear(),sourceTerminal:false}).treatment).toBe('OPERATIONALLY_ACTIVE'));
 for(const [key,value]of [['activity','ACTIVE'],['obligations','OPEN'],['missingEvidence','CURRENT'],['standardProtection','CURRENT']] as const)it(`does not exempt current ${key}`,()=>expect(classifyLegacyVerificationDebt({...clear(),[key]:value}).treatment).toBe('OPERATIONALLY_ACTIVE'));
 for(const key of ['activity','obligations','missingEvidence','standardProtection'] as const){
  it(`unknown ${key} requires review`,()=>expect(classifyLegacyVerificationDebt({...clear(),[key]:'UNKNOWN'}).treatment).toBe('NEEDS_HUMAN_REVIEW'));
  it(`requires canonical provenance for ${key}`,()=>{const e=clear();delete e.provenance[key];expect(classifyLegacyVerificationDebt(e).treatment).toBe('NEEDS_HUMAN_REVIEW')});
 }
 it('does not treat terminal status or absence from a guest list as clearance',()=>expect(classifyLegacyVerificationDebt({...clear(),obligations:'UNKNOWN',missingEvidence:'UNKNOWN',standardProtection:'UNKNOWN',provenance:{activity:'canonical:checked-out'}}).treatment).toBe('NEEDS_HUMAN_REVIEW'));
});
