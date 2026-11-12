import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
import type {BarUnitConfirmation} from './bar-count-units';
export type BarInventoryOperationalStatus="NEGATIVE"|"OUT"|"BELOW_MIN"|"BELOW_IDEAL"|"THRESHOLDS_NOT_SET"|"OK";

export interface BarInventoryThreshold{
  supplyUuid:string;
  supplyId:string|null;
  name:string;
  unitLabel:string;
  minimum:number;
  ideal:number;
  updatedAt:string;
  unitConfirmation?:BarUnitConfirmation;
}

export interface BarInventoryStandardVersion extends HumanAttributed{
  version:number;
  status:"DRAFT"|"PUBLISHED";
  thresholds:BarInventoryThreshold[];
  createdAt:string;
  updatedAt:string;
  publishedAt?:string;
  publishedBy?:string;
  thresholdChange?:BarInventoryThresholdChange;
}

export interface BarInventoryThresholdChange extends HumanAttributed{
  propertyId:string;
  supplyUuid:string;
  supplyId:string|null;
  name:string;
  previousMinimum:number|null;
  previousIdeal:number|null;
  minimum:number;
  ideal:number;
  actor:string;
  timestamp:string;
}

export interface BarInventoryStandardState extends HumanAttributed{
  published:BarInventoryStandardVersion|null;
  draft:BarInventoryStandardVersion|null;
  history:BarInventoryStandardVersion[];
}

export type BarInventoryThresholdInput=Omit<BarInventoryThreshold,"updatedAt">;
export type BarInventoryStandardResult={ok:true;state:BarInventoryStandardState}|{ok:false;error:string;state:BarInventoryStandardState};

export const emptyBarInventoryStandardState:BarInventoryStandardState={published:null,draft:null,history:[]};

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const finite=(value:unknown)=>typeof value==="number"&&Number.isFinite(value);

function normalizeThreshold(value:unknown):BarInventoryThreshold|null{
  const row=object(value);const supplyUuid=typeof row.supplyUuid==="string"?row.supplyUuid.trim():"";const name=typeof row.name==="string"?row.name.trim():"";const unitLabel=typeof row.unitLabel==="string"?row.unitLabel.trim():"";
  if(!supplyUuid||!name||!unitLabel||!finite(row.minimum)||!finite(row.ideal))return null;
  const minimum=Number(row.minimum),ideal=Number(row.ideal);if(minimum<0||ideal<minimum)return null;
  const c=object(row.unitConfirmation),actor=object(c.actor);
  const unitConfirmation=(c.unit==='BOX'||c.unit==='BOTTLE')&&typeof c.confirmedAt==='string'&&Number.isFinite(Date.parse(c.confirmedAt))&&typeof actor.actorUserId==='string'&&typeof actor.actorName==='string'&&typeof actor.actorRole==='string'&&typeof actor.actorUserCode==='string'&&(c.rawPresentationName===null||typeof c.rawPresentationName==='string')&&(c.rawPresentationUnit===null||typeof c.rawPresentationUnit==='string')&&typeof c.pricePerUnitConfirmed==='boolean'?{...c,actor:{...actor}} as BarUnitConfirmation:undefined;
  return{supplyUuid,supplyId:typeof row.supplyId==="string"?row.supplyId:null,name,unitLabel,minimum,ideal,updatedAt:typeof row.updatedAt==="string"?row.updatedAt:"",...(unitConfirmation?{unitConfirmation}:{})};
}

function normalizeVersion(value:unknown,expectedStatus:"DRAFT"|"PUBLISHED"):BarInventoryStandardVersion|null{
  const row=object(value);const version=Number(row.version);if(!Number.isInteger(version)||version<1)return null;
  const thresholds=Array.isArray(row.thresholds)?row.thresholds.map(normalizeThreshold).filter((item):item is BarInventoryThreshold=>Boolean(item)):[];
  const change=object(row.thresholdChange);
  const thresholdChange=typeof change.propertyId==="string"&&typeof change.supplyUuid==="string"&&typeof change.name==="string"&&typeof change.actor==="string"&&typeof change.timestamp==="string"&&finite(change.minimum)&&finite(change.ideal)&&(change.previousMinimum===null||finite(change.previousMinimum))&&(change.previousIdeal===null||finite(change.previousIdeal))?{...humanAttributionOf(change),propertyId:change.propertyId,supplyUuid:change.supplyUuid,supplyId:typeof change.supplyId==="string"?change.supplyId:null,name:change.name,previousMinimum:change.previousMinimum as number|null,previousIdeal:change.previousIdeal as number|null,minimum:Number(change.minimum),ideal:Number(change.ideal),actor:change.actor,timestamp:change.timestamp}:undefined;
  return{...humanAttributionOf(row),version,status:expectedStatus,thresholds,createdAt:typeof row.createdAt==="string"?row.createdAt:"",updatedAt:typeof row.updatedAt==="string"?row.updatedAt:"",publishedAt:typeof row.publishedAt==="string"?row.publishedAt:undefined,publishedBy:typeof row.publishedBy==="string"?row.publishedBy:undefined,...(thresholdChange?{thresholdChange}:{})};
}

export function normalizeBarInventoryStandard(value:unknown):BarInventoryStandardState{
  const row=object(value);const published=normalizeVersion(row.published,"PUBLISHED"),draft=normalizeVersion(row.draft,"DRAFT");
  const history=Array.isArray(row.history)?row.history.map(item=>normalizeVersion(item,"PUBLISHED")).filter((item):item is BarInventoryStandardVersion=>Boolean(item)):[];
  return{...humanAttributionOf(row),published,draft,history};
}

export function barInventoryThresholdMap(version:BarInventoryStandardVersion|null|undefined){
  return new Map((version?.thresholds??[]).map(item=>[item.supplyUuid,item]));
}

export function evaluateBarInventoryStatus(current:number,threshold?:BarInventoryThreshold|null):BarInventoryOperationalStatus{
  if(current<0)return"NEGATIVE";
  if(current===0)return"OUT";
  if(!threshold)return"THRESHOLDS_NOT_SET";
  if(current<threshold.minimum)return"BELOW_MIN";
  if(current<threshold.ideal)return"BELOW_IDEAL";
  return"OK";
}

export function validateBarInventoryThreshold(input:BarInventoryThresholdInput):string|null{
  if(!input.supplyUuid.trim())return"A Parrot supply is required.";
  if(!input.name.trim())return"Supply name is required.";
  if(!input.unitLabel.trim())return"Presentation unit is required.";
  if(!Number.isFinite(input.minimum)||input.minimum<0)return"Minimum must be zero or greater.";
  if(!Number.isFinite(input.ideal)||input.ideal<0)return"PAR / ideal must be zero or greater.";
  if(input.ideal<input.minimum)return"PAR / ideal cannot be below the minimum.";
  return null;
}

export function saveBarInventoryThreshold(state:BarInventoryStandardState,input:BarInventoryThresholdInput,propertyId:string,actor:string,now:string):BarInventoryStandardResult{
  const error=validateBarInventoryThreshold(input);if(error)return{ok:false,error,state};
  const next:BarInventoryThreshold={...input,supplyUuid:input.supplyUuid.trim(),name:input.name.trim(),unitLabel:input.unitLabel.trim(),updatedAt:now};
  const previous=state.published?.thresholds.find(item=>item.supplyUuid===next.supplyUuid);
  if(previous?.unitConfirmation)next.unitConfirmation=previous.unitConfirmation;
  if(previous&&previous.minimum===next.minimum&&previous.ideal===next.ideal)return{ok:true,state};
  // Change only this canonical supply. A retained legacy draft must never be
  // silently published or lost when an operator saves one threshold.
  const thresholds=(state.published?.thresholds??[]).filter(item=>item.supplyUuid!==next.supplyUuid).map(item=>({...item}));
  thresholds.push(next);thresholds.sort((a,b)=>a.name.localeCompare(b.name));
  const published:BarInventoryStandardVersion={version:(state.published?.version??0)+1,status:"PUBLISHED",thresholds,createdAt:now,updatedAt:now,publishedAt:now,publishedBy:actor,thresholdChange:{propertyId,supplyUuid:next.supplyUuid,supplyId:next.supplyId,name:next.name,previousMinimum:previous?.minimum??null,previousIdeal:previous?.ideal??null,minimum:next.minimum,ideal:next.ideal,actor,timestamp:now}};
  const history=state.published?[{...state.published,thresholds:state.published.thresholds.map(item=>({...item}))},...state.history]:state.history;
  return{ok:true,state:{...state,published,history}};
}

export function beginBarInventoryDraft(state:BarInventoryStandardState,now:string):BarInventoryStandardState{
  if(state.draft)return state;
  const source=state.published?.thresholds??[];
  return{...state,draft:{version:(state.published?.version??0)+1,status:"DRAFT",thresholds:source.map(item=>({...item})),createdAt:now,updatedAt:now}};
}

export function setBarInventoryDraftThreshold(state:BarInventoryStandardState,input:BarInventoryThresholdInput,now:string):BarInventoryStandardResult{
  const error=validateBarInventoryThreshold(input);if(error)return{ok:false,error,state};
  const withDraft=beginBarInventoryDraft(state,now);const draft=withDraft.draft!;const next:BarInventoryThreshold={...input,supplyUuid:input.supplyUuid.trim(),name:input.name.trim(),unitLabel:input.unitLabel.trim(),updatedAt:now};
  const thresholds=draft.thresholds.some(item=>item.supplyUuid===next.supplyUuid)?draft.thresholds.map(item=>item.supplyUuid===next.supplyUuid?next:item):[...draft.thresholds,next];
  thresholds.sort((a,b)=>a.name.localeCompare(b.name));
  return{ok:true,state:{...withDraft,draft:{...draft,thresholds,updatedAt:now}}};
}

export function removeBarInventoryDraftThreshold(state:BarInventoryStandardState,supplyUuid:string,now:string):BarInventoryStandardState{
  const withDraft=beginBarInventoryDraft(state,now);const draft=withDraft.draft!;
  return{...withDraft,draft:{...draft,thresholds:draft.thresholds.filter(item=>item.supplyUuid!==supplyUuid),updatedAt:now}};
}

export function validateBarInventoryDraftForPublish(draft:BarInventoryStandardVersion|null|undefined):string|null{
  if(!draft)return"Start a draft before publishing.";
  if(draft.thresholds.length===0)return"Add at least one inventory threshold before publishing.";
  for(const threshold of draft.thresholds){const error=validateBarInventoryThreshold(threshold);if(error)return`${threshold.name}: ${error}`;}
  return null;
}

export function publishBarInventoryDraft(state:BarInventoryStandardState,actor:string,now:string):BarInventoryStandardResult{
  const error=validateBarInventoryDraftForPublish(state.draft);if(error)return{ok:false,error,state};
  const draft=state.draft!;const published:BarInventoryStandardVersion={...draft,status:"PUBLISHED",thresholds:draft.thresholds.map(item=>({...item})),updatedAt:now,publishedAt:now,publishedBy:actor.trim()||"House OS user"};
  const history=state.published?[{...state.published,thresholds:state.published.thresholds.map(item=>({...item}))},...state.history]:state.history;
  return{ok:true,state:{published,draft:null,history}};
}

export function discardBarInventoryDraft(state:BarInventoryStandardState):BarInventoryStandardState{return{...state,draft:null};}
