import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
export const operatingModes=["DEVELOPMENT","PILOT","LIVE"] as const;
export type OperatingMode=(typeof operatingModes)[number];

export interface OperatingModeHistoryEntry extends HumanAttributed{
  from:OperatingMode|null;
  to:OperatingMode;
  changedAt:string;
  changedBy:string;
  reason:string;
}

export interface OperatingModeState extends HumanAttributed{
  propertyId:string;
  mode:OperatingMode;
  changedAt:string|null;
  changedBy:string|null;
  reason:string|null;
  history:OperatingModeHistoryEntry[];
}

export const isOperatingMode=(value:unknown):value is OperatingMode=>typeof value==="string"&&operatingModes.includes(value as OperatingMode);

export function defaultOperatingModeState(propertyId:string):OperatingModeState{
  return{propertyId,mode:"DEVELOPMENT",changedAt:null,changedBy:null,reason:null,history:[]};
}

export function normalizeOperatingModeState(value:unknown,propertyId:string):OperatingModeState{
  if(!value||typeof value!=="object"||Array.isArray(value))return defaultOperatingModeState(propertyId);
  const row=value as Record<string,unknown>;
  const mode=isOperatingMode(row.mode)?row.mode:"DEVELOPMENT";
  const history=Array.isArray(row.history)?row.history.filter((entry):entry is OperatingModeHistoryEntry=>{
    if(!entry||typeof entry!=="object"||Array.isArray(entry))return false;
    const item=entry as Record<string,unknown>;
    return(item.from===null||isOperatingMode(item.from))&&isOperatingMode(item.to)&&typeof item.changedAt==="string"&&typeof item.changedBy==="string"&&typeof item.reason==="string";
  }):[];
  return{
    ...humanAttributionOf(row),
    propertyId:typeof row.propertyId==="string"&&row.propertyId?row.propertyId:propertyId,
    mode,
    changedAt:typeof row.changedAt==="string"?row.changedAt:null,
    changedBy:typeof row.changedBy==="string"?row.changedBy:null,
    reason:typeof row.reason==="string"?row.reason:null,
    history,
  };
}

export function transitionOperatingMode(current:OperatingModeState,to:OperatingMode,changedBy:string,reason:string,changedAt=new Date().toISOString()):OperatingModeState{
  const cleanReason=reason.trim();
  if(!cleanReason)throw new Error("A reason is required to change House OS operating mode.");
  if(current.mode===to)return current;
  const entry:OperatingModeHistoryEntry={from:current.mode,to,changedAt,changedBy,reason:cleanReason};
  return{...current,mode:to,changedAt,changedBy,reason:cleanReason,history:[entry,...current.history]};
}
