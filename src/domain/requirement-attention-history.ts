import {COMMISSIONING_PROPERTY} from './commissioning-reset';

// One reviewed administrative decision, not a general-purpose queue reset.
// Production IDs remain in the Owner's private manifest, never in client bundles.
export const ATTENTION_SELECTION_DIGEST='56b935ab7404e4ce7ca5224c4b6eb3a6e55e23d22c3083bb804abafcd210ac2f';
export type AttentionVersion={id:string;updatedAt:string;rowHash:string};
export type AttentionSelection={schemaVersion:1;propertyId:string;reviewedAt:string;keepMaintenance:AttentionVersion;versions:AttentionVersion[]};
export type AttentionHistoryCommand={operation:'SELECTED_ATTENTION_HISTORY';expectedActorId:string;requestId:string;previewToken:string;reason:string;selection:AttentionSelection};
export type AttentionPartition={approvedTargets:51;actualRetired:number;alreadyVerifiedSkipped:number};
export type AttentionHistoryReceipt=AttentionPartition&{schemaVersion:1;operation:'SELECTED_ATTENTION_HISTORY';requestId:string;propertyId:string;actorUserId:string;actor:string;recordedAt:string;recordedOperatingDate:string;selectionDigest:string;outcome:'HISTORY_RECORDED'|'NO_ACTION_REQUIRED';maintenanceKept:1;removed:0;reason:string;previewToken:string;replayed?:boolean};
export type AttentionHistoryPreview=AttentionPartition&{available:boolean;complete:boolean;reason?:string;token?:string;maintenanceKept:1;selectionDigest:string;recordedOperatingDate?:string;observedAt?:string};
export function validAttentionPartition(value:AttentionPartition){return value.approvedTargets===51&&Number.isInteger(value.actualRetired)&&value.actualRetired>=0&&value.actualRetired<=51&&Number.isInteger(value.alreadyVerifiedSkipped)&&value.alreadyVerifiedSkipped>=0&&value.actualRetired+value.alreadyVerifiedSkipped===51;}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('A reviewed selection is required.');return v as Record<string,unknown>;};
const keys=(v:Record<string,unknown>,expected:string)=>{if(Object.keys(v).sort().join(',')!==expected)throw Error('The reviewed selection scope was altered.');};
function version(value:unknown):AttentionVersion{
 const v=object(value);keys(v,'id,rowHash,updatedAt');
 if(typeof v.id!=='string'||!uuid.test(v.id)||typeof v.rowHash!=='string'||!(/^[0-9a-f]{32}$/).test(v.rowHash)||typeof v.updatedAt!=='string'||!stamp(v.updatedAt))throw Error('Exact saved IDs, versions and row fingerprints are required.');
 return v as AttentionVersion;
}
function stamp(value:string){return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19);}
export function attentionSelection(value:unknown):AttentionSelection{
 const v=object(value);keys(v,'keepMaintenance,propertyId,reviewedAt,schemaVersion,versions');
 if(v.schemaVersion!==1||v.propertyId!==COMMISSIONING_PROPERTY||typeof v.reviewedAt!=='string'||!stamp(v.reviewedAt)||!Array.isArray(v.versions)||v.versions.length!==51)throw Error('Only the reviewed 51-version Apapacho selection is supported.');
 const keepMaintenance=version(v.keepMaintenance),versions=v.versions.map(version);
 if(new Set(versions.map(x=>x.id)).size!==51||versions.some(x=>x.id===keepMaintenance.id))throw Error('Maintenance and duplicate IDs cannot enter the selected history scope.');
 return{schemaVersion:1,propertyId:v.propertyId,reviewedAt:v.reviewedAt,keepMaintenance,versions:versions.sort((a,b)=>a.id.localeCompare(b.id))};
}
/** Stable cross-language digest input. Each field is validated before encoding. */
export function attentionSelectionText(s:AttentionSelection){return[1,s.propertyId,s.reviewedAt,`keep:${s.keepMaintenance.id}|${s.keepMaintenance.updatedAt}|${s.keepMaintenance.rowHash}`,...s.versions.map(v=>`retire:${v.id}|${v.updatedAt}|${v.rowHash}`)].join('\n');}
export function attentionHistoryCommand(value:unknown,actorId:string):AttentionHistoryCommand{
 const v=object(value);keys(v,'expectedActorId,operation,previewToken,reason,requestId,selection');
 if(v.operation!=='SELECTED_ATTENTION_HISTORY'||v.expectedActorId!==actorId||typeof v.requestId!=='string'||!uuid.test(v.requestId)||typeof v.previewToken!=='string'||!/^selected:[0-9a-f]{32}$/.test(v.previewToken)||typeof v.reason!=='string'||v.reason.trim().length<8||v.reason.length>500)throw Error('Review the exact selection with the current Owner account, request ID and reason.');
 return{...v,selection:attentionSelection(v.selection)} as AttentionHistoryCommand;
}
