import type {Requirement} from './requirement';
export const COMMISSIONING_PROPERTY='8335835769864192';
export const COMMISSIONING_SCOPE=`commissioning-reset-v1:${COMMISSIONING_PROPERTY}`;
export type ResetReceipt={schemaVersion:1;requestId:string;propertyId:string;actorUserId:string;actor:string;recordedAt:string;reason:string;cutoffDay:string;cutoffAt:string;removed:number;candidates:number;exclusions:Record<string,number>;previewToken:string;replayed?:boolean;operation?:'BASELINE_RETIREMENT';retired?:number;alreadyHistoryCovered?:number;bySource?:Record<string,number>;byStatus?:Record<string,number>};
export type ResetPreview={available:boolean;reason?:string;complete?:boolean;schemaVersion?:1;cutoffDay?:string;previousCutoffDay?:string|null;candidates?:number;eligible?:number;exclusions?:Record<string,number>;token?:string;observedAt?:string;receipt?:ResetReceipt|null;lastReceipt?:ResetReceipt|null;operation?:'BASELINE_RETIREMENT';ids?:string[];alreadyHistoryCovered?:number;bySource?:Record<string,number>;byStatus?:Record<string,number>};
export type ResetCommand={requestId:string;previewToken:string;reason:string;expectedActorId:string};
export type BaselineResetCommand=ResetCommand&{operation:'BASELINE_RETIREMENT'};
/** Expanded scope must be explicit. The versioned token also makes the
 * SQL-first installation fail closed under the previous application's parser. */
export function baselineResetCommand(value:unknown,actorId:string):BaselineResetCommand{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('An explicit full-baseline command is required.');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).sort().join(',')!=='expectedActorId,operation,previewToken,reason,requestId'||v.operation!=='BASELINE_RETIREMENT'
  ||typeof v.previewToken!=='string'||!/^baseline:[0-9a-f]{32}$/.test(v.previewToken))throw Error('Review the complete baseline using the current Owner interface.');
 const {operation:_,...rest}=v;resetCommand({...rest,previewToken:v.previewToken.slice(9)},actorId);
 return v as BaselineResetCommand;
}
export function commissioningCutoff(value:unknown):string|null{
 if(value===null||value===undefined)return null;
 const v=value as {schemaVersion?:unknown;propertyId?:unknown;cutoffDay?:unknown};
 if(v.schemaVersion!==1||v.propertyId!==COMMISSIONING_PROPERTY||typeof v.cutoffDay!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.cutoffDay)||!Number.isFinite(Date.parse(v.cutoffDay+'T12:00:00Z'))||new Date(v.cutoffDay+'T12:00:00Z').toISOString().slice(0,10)!==v.cutoffDay)throw Error('Commissioning cutoff is unavailable; reconciliation was not allowed to recreate historical work.');
 return v.cutoffDay;
}
/** Only this explicitly reviewed generated daily-service class is subject to the
 * commissioning cutoff. Current service and all genuine/persistent sources stay eligible. */
export function obsoleteCommissioningCandidate(row:Requirement,cutoff:string|null){
 if(!cutoff||row.source!=='CLOUDBEDS'||row.policy.source!=='PUBLISHED_STANDARD'||row.policy.standardId!=='std-stayover-clean')return false;
 const day=/^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef)?.[1];
 return Boolean(day&&day<cutoff);
}
export function resetCommand(value:unknown,actorId:string):ResetCommand{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('A reviewed reset command is required.');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).sort().join(',')!=='expectedActorId,previewToken,reason,requestId'||v.expectedActorId!==actorId)throw Error('The signed-in account changed or the reset scope was altered. Review again.');
 if(typeof v.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v.requestId)||typeof v.previewToken!=='string'||!/^[0-9a-f]{32}$/.test(v.previewToken)||typeof v.reason!=='string'||v.reason.trim().length<8||v.reason.length>500)throw Error('A valid preview, request ID and reason of 8–500 characters are required.');
 return v as ResetCommand;
}
