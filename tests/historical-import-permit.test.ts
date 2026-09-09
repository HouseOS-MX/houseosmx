import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {historicalImportAccess,assertReviewedHistory,reviewedHistory as r} from '@/server/historical-import-permit';
import type {HistoricalImport} from '@/domain/historical-financial';
const now=Date.parse('2026-09-09T12:00:00Z');
const permit={actorId:'approved-controller',approvalId:'Mario-release-approval',propertyId:r.propertyId,sourceHash:r.sourceHash,notBefore:'2026-09-09T11:59:00Z',expiresAt:'2026-09-09T12:59:00Z'};
beforeEach(()=>{vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('SUPABASE_URL','https://ovpcjlrafcvqiholopfd.supabase.co');vi.stubEnv('HOUSEOS_PREVIEW_ISOLATED','false');vi.stubEnv('HOUSEOS_HISTORICAL_IMPORT_PERMIT',JSON.stringify(permit))});
afterEach(()=>vi.unstubAllEnvs());
describe('Bounded Production permit (no Production requests)',()=>{
 it('uses the same public URL fallback and normalization as canonical storage',()=>{
  vi.stubEnv('SUPABASE_URL','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL',' https://ovpcjlrafcvqiholopfd.supabase.co/\n');
  expect(historicalImportAccess(permit.actorId,r.propertyId,now)?.approvalId).toBe(permit.approvalId);
  vi.stubEnv('SUPABASE_URL','https://other.supabase.co');
  expect(historicalImportAccess(permit.actorId,r.propertyId,now)).toBeNull();
  vi.stubEnv('SUPABASE_URL',' ');
  expect(historicalImportAccess(permit.actorId,r.propertyId,now)).toBeNull();
 });
 it('replays the exact approved September 9 permit without network access',()=>{
  vi.stubEnv('SUPABASE_URL','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://ovpcjlrafcvqiholopfd.supabase.co');
  const exact={actorId:'011b99ea-ac60-41e3-a141-542d0c596ba8',approvalId:'MARIO-APAPACHO-HISTORY-2025-ONE-TIME-01',propertyId:r.propertyId,sourceHash:r.sourceHash,notBefore:'2026-09-09T15:00:00Z',expiresAt:'2026-09-09T16:00:00Z'};
  vi.stubEnv('HOUSEOS_HISTORICAL_IMPORT_PERMIT',JSON.stringify(exact));
  expect(historicalImportAccess(exact.actorId,r.propertyId,Date.parse('2026-09-09T15:42:40.907Z'))?.approvalId).toBe(exact.approvalId);
  expect(historicalImportAccess('other',r.propertyId,Date.parse('2026-09-09T15:42:40.907Z'))).toBeNull();
  expect(historicalImportAccess(exact.actorId,r.propertyId,Date.parse(exact.expiresAt))).toBeNull();
  vi.stubEnv('HOUSEOS_HISTORICAL_IMPORT_PERMIT','');
  expect(historicalImportAccess(exact.actorId,r.propertyId,Date.parse('2026-09-09T15:42:40.907Z'))).toBeNull();
 });
 it('requires exact actor, property, source approval and live window',()=>{expect(historicalImportAccess(permit.actorId,r.propertyId,now)?.approvalId).toBe(permit.approvalId);expect(historicalImportAccess('other',r.propertyId,now)).toBeNull();expect(historicalImportAccess(permit.actorId,'other',now)).toBeNull();expect(historicalImportAccess(permit.actorId,r.propertyId,now+3600000)).toBeNull();expect(historicalImportAccess(permit.actorId,r.propertyId,now-120000)).toBeNull()});
 it.each(['','null','{}','{bad',JSON.stringify({...permit,sourceHash:'other'}),JSON.stringify({...permit,expiresAt:'2027-01-01'}),JSON.stringify({...permit,extra:true})])('fails closed for invalid permit %s',value=>{vi.stubEnv('HOUSEOS_HISTORICAL_IMPORT_PERMIT',value);expect(historicalImportAccess(permit.actorId,r.propertyId,now)).toBeNull()});
 it('rejects Production with isolated database or Preview flags',()=>{vi.stubEnv('SUPABASE_URL','https://ibpervapzxpkpxhuownv.supabase.co');expect(historicalImportAccess(permit.actorId,r.propertyId,now)).toBeNull();vi.stubEnv('SUPABASE_URL','https://ovpcjlrafcvqiholopfd.supabase.co');vi.stubEnv('HOUSEOS_PREVIEW_ISOLATED','true');expect(historicalImportAccess(permit.actorId,r.propertyId,now)).toBeNull()});
 it('permits rehearsal only with all existing isolation guards',()=>{vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('HOUSEOS_PREVIEW_ISOLATED','true');vi.stubEnv('HOUSEOS_PREVIEW_SUPABASE_REF','ibpervapzxpkpxhuownv');vi.stubEnv('SUPABASE_URL','https://ibpervapzxpkpxhuownv.supabase.co');expect(historicalImportAccess('synthetic',r.propertyId,now)?.approvalId).toBe('ISOLATED_PREVIEW_REHEARSAL');vi.stubEnv('HOUSEOS_PREVIEW_SUPABASE_REF','other');expect(historicalImportAccess('synthetic',r.propertyId,now)).toBeNull()});
});
describe('Reviewed manifest',()=>{
 const source=()=>({sourceHash:r.sourceHash,propertyId:r.propertyId,year:2025,currency:'MXN',normalizationVersion:r.normalizationVersion,days:Array.from({length:35},()=>({metrics:{a:{status:'CONFLICT',cents:null}}})),expenses:Array.from({length:285},()=>({})),warnings:Array.from({length:33},()=>({code:'DUPLICATE_VALUE_CONFLICT'}))}) as unknown as HistoricalImport;
 it('accepts only exact reviewed counts and unknown conflict values',()=>{expect(()=>assertReviewedHistory(source())).not.toThrow();for(const key of ['sourceHash','propertyId','normalizationVersion'] as const){const s=source();Object.assign(s,{[key]:'other'});expect(()=>assertReviewedHistory(s)).toThrow()}const s=source();s.expenses.pop();expect(()=>assertReviewedHistory(s)).toThrow();const t=source();Object.values(t.days[0].metrics)[0]!.cents=1;expect(()=>assertReviewedHistory(t)).toThrow()});
});

