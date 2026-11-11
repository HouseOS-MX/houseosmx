import type {RequirementLifecycleControl} from './requirement-lifecycle';
import type {ResetCommand} from './commissioning-reset';

export type CapacityCommissioningHistory={kind:'COMMISSIONING_HISTORY';propertyId:string;controlId:string;sourceRef:string;serviceDate:string;cutoffDay:string;requestId:string;recordedAt:string};
export type CapacityHistoryReceipt={schemaVersion:1;requestId:string;propertyId:string;actorUserId:string;actor:string;recordedAt:string;reason:string;cutoffDay:string;retired:number;candidates:number;exclusions:Record<string,number>;previewToken:string;replayed?:boolean};
export type CapacityHistoryPreview={available:boolean;reason?:string;complete?:boolean;cutoffDay?:string;eligible?:number;candidates?:number;exclusions?:Record<string,number>;token?:string;observedAt?:string;lastReceipt?:CapacityHistoryReceipt|null;receipt?:CapacityHistoryReceipt|null};
export type CapacityHistoryCommand=ResetCommand;
type ControlIdentity={id:string;requirementSourceRef:string;latestSignal:{date:string}};
/** An explicit Owner commissioning disposition, never proof of restored capacity.
 * Ordinary cancellation/reopen remains owned by the existing lifecycle engine. */
export function capacityCommissioningHistory(record:ControlIdentity,controls:Record<string,RequirementLifecycleControl>){
 const control=Object.values(controls).find(c=>c.statusOverride==='CANCELLED'&&c.commissioningHistory?.kind==='COMMISSIONING_HISTORY'&&c.commissioningHistory.propertyId==='8335835769864192'&&c.commissioningHistory.controlId===record.id&&c.commissioningHistory.sourceRef===record.requirementSourceRef&&c.commissioningHistory.serviceDate===record.latestSignal.date);
 if(control&&(!control.cancellation||!Number.isFinite(Date.parse(control.commissioningHistory!.recordedAt))||!control.commissioningHistory!.requestId||!(control.commissioningHistory!.serviceDate<control.commissioningHistory!.cutoffDay)))throw Error('Capacity commissioning history is unavailable; no current controls were hidden.');
 return control?.commissioningHistory||null;
}
