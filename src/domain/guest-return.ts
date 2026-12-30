import type {GuestCase} from './types';
import {routineCareCategory} from './guest-recovery';

export type ReturnStatus='Waiting'|'Check now'|'Review due';
export type ReturnSummary={owner:string;due:string;status:ReturnStatus;automatic:boolean;confirmed?:'Desk'|'Cloudbeds'};
export type ReturnPanel={caseId:string;token:string;canAssign:boolean;canConfirm:boolean;recipients:{id:string;name:string}[];summary:ReturnSummary|null;sourceIssue:boolean};

// Return reminders are an addition to routine care. They cannot defer protected work.
export function supportsReturn(row:GuestCase){
 if(row.status==='RESOLVED'||row.severity==='critical'||row.intake?.alertId||row.intake?.risk==='yes'||row.intake?.risk==='unsure'||row.category==='Safety'
   ||row.conduct||row.noShow||row.cleaningObstruction||row.containment||row.blockedUnitIds?.length||row.commissioningDisposition)return false;
 return routineCareCategory(row.category);
}
