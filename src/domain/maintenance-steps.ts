import type {MaintenanceTicket} from './tools';

export type MaintenanceStepStatus='PENDING'|'IN_PROGRESS'|'BLOCKED'|'COMPLETED';
export type MaintenanceStep={id:string;action:string;personId:string;personName:string;status:MaintenanceStepStatus;note?:string};
export type MaintenanceStepAction='ADD'|'EDIT'|'START'|'BLOCK'|'COMPLETE'|'REOPEN';
export type MaintenanceStepCommand={operationId:string;expectedRevision:number;type:MaintenanceStepAction;stepId?:string;action?:string;personId?:string;note?:string};
export type MaintenanceStepReceipt={id:string;fingerprint:string;at:string;actorUserId:string;actorPersonId?:string;actorName:string;type:MaintenanceStepAction;stepId:string;before:MaintenanceStep|null;after:MaintenanceStep};
export type MaintenanceWorkSteps={revision:number;steps:MaintenanceStep[];history:MaintenanceStepReceipt[]};
export const nextMaintenanceStep=(work:MaintenanceWorkSteps|undefined)=>work?.steps.find(step=>step.status!=='COMPLETED');
export const maintenanceStepsComplete=(ticket:Pick<MaintenanceTicket,'workSteps'>)=>!ticket.workSteps||ticket.workSteps.steps.every(step=>step.status==='COMPLETED');
export const isMaintenanceContributor=(ticket:MaintenanceTicket,personId:string,actorUserId?:string)=>ticket.assignedPersonId===personId||Boolean(ticket.workSteps?.history.some(receipt=>receipt.type==='COMPLETE'&&(receipt.actorPersonId===personId||Boolean(actorUserId&&receipt.actorUserId===actorUserId))));
export function maintenanceStepProgress(work:MaintenanceWorkSteps|undefined){return{complete:work?.steps.filter(s=>s.status==='COMPLETED').length??0,total:work?.steps.length??0,next:nextMaintenanceStep(work)};}

/** Client input contains intent only; identities, state, clocks and receipts are server-owned. */
export function parseMaintenanceStepCommand(value:unknown):MaintenanceStepCommand{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid repair step command.');
 const row=value as Record<string,unknown>;
 if(Object.keys(row).some(k=>!['operationId','expectedRevision','type','stepId','action','personId','note'].includes(k))||typeof row.operationId!=='string'||!/^\w[\w-]{15,79}$/.test(row.operationId)||!Number.isSafeInteger(row.expectedRevision)||Number(row.expectedRevision)<0||!['ADD','EDIT','START','BLOCK','COMPLETE','REOPEN'].includes(String(row.type)))throw Error('Invalid repair step command.');
 const type=row.type as MaintenanceStepAction;
 const text=(key:string,max:number,required=false)=>{const v=row[key];if(v===undefined&&!required)return undefined;if(typeof v!=='string'||v.length>max||required&&!v.trim())throw Error(`A valid ${key} is required.`);return v.trim();};
 const stepId=text('stepId',160,type!=='ADD'),action=text('action',240,type==='ADD'||type==='EDIT'),personId=text('personId',160,type==='ADD'||type==='EDIT'),note=text('note',1000,['EDIT','BLOCK','COMPLETE','REOPEN'].includes(type));
 if(type==='ADD'&&stepId!==undefined||!['ADD','EDIT'].includes(type)&&(action!==undefined||personId!==undefined))throw Error('Unexpected repair step fields.');
 return{operationId:row.operationId,expectedRevision:Number(row.expectedRevision),type,...(stepId?{stepId}:{}),...(action?{action}:{}),...(personId?{personId}:{}),...(note?{note}:{})};
}
