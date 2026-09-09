import type {HistoricalImport} from '@/domain/historical-financial';

export const reviewedHistory = {
  sourceHash:'41e847e013d87c81c0d88902bc38a70eaaec46b1e84df78d62577c0d9d7fffad',
  propertyId:'8335835769864192', year:2025, currency:'MXN',
  normalizationVersion:'apapacho-csv-v1', days:35, expenses:285, conflicts:33,
} as const;

// This is deployment configuration, never a client-supplied grant. No permit is enabled by this code.
export function historicalImportAccess(actorId:string,propertyId:string,now=Date.now()) {
  // Match house-store remoteConfig: check the actual configured storage destination.
  const storageUrl=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim().replace(/\/$/,'');
  if(propertyId!==reviewedHistory.propertyId)return null;
  if(process.env.VERCEL_ENV==='preview'&&process.env.HOUSEOS_PREVIEW_ISOLATED==='true'&&
    process.env.HOUSEOS_PREVIEW_SUPABASE_REF==='ibpervapzxpkpxhuownv'&&
    storageUrl==='https://ibpervapzxpkpxhuownv.supabase.co')
    return {approvalId:'ISOLATED_PREVIEW_REHEARSAL',actorId,sourceHash:reviewedHistory.sourceHash};
  if(process.env.VERCEL_ENV!=='production'||
    storageUrl!=='https://ovpcjlrafcvqiholopfd.supabase.co'||
    process.env.HOUSEOS_PREVIEW_ISOLATED==='true')return null;
  try {
    const p=JSON.parse(process.env.HOUSEOS_HISTORICAL_IMPORT_PERMIT||'null');
    if(!p||Object.keys(p).sort().join(',')!=='actorId,approvalId,expiresAt,notBefore,propertyId,sourceHash')return null;
    const start=Date.parse(p.notBefore),end=Date.parse(p.expiresAt);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>3600000||now<start||now>=end)return null;
    if(p.actorId!==actorId||p.propertyId!==propertyId||p.sourceHash!==reviewedHistory.sourceHash||
      typeof p.approvalId!=='string'||!p.approvalId.trim()||p.approvalId.length>160)return null;
    return {approvalId:p.approvalId,actorId,sourceHash:p.sourceHash};
  } catch {return null}
}

export function assertReviewedHistory(source:HistoricalImport) {
  const r=reviewedHistory;
  if(source.sourceHash!==r.sourceHash||source.propertyId!==r.propertyId||source.year!==r.year||
    source.currency!==r.currency||source.normalizationVersion!==r.normalizationVersion||
    source.days.length!==r.days||source.expenses.length!==r.expenses||
    source.warnings.filter(w=>w.code==='DUPLICATE_VALUE_CONFLICT').length!==r.conflicts||
    source.days.some(d=>Object.values(d.metrics).some(v=>v?.status==='CONFLICT'&&v.cents!==null)))
    throw new Error('Source does not match the reviewed Apapacho file and preserved data-quality manifest. Nothing imported.');
}

