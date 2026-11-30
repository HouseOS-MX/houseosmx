import {hasPermission,hasPropertyAccess,type AccessProfile} from "@/config/access/permissions";
import {emptyBarInventoryStandardState,normalizeBarInventoryStandard,saveBarInventoryThreshold,type BarInventoryStandardState} from "@/domain/bar-inventory-standard";
import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import {getParrotInventorySnapshot,APAPACHO_PARROT_SUPPLY_CENTER} from "@/server/parrot";
import {barUnitConfirmationTargets,barConfirmedUnit,madrilenaSupply,validBarBottleQuote,type BarCountUnit,type BarBottleQuote} from '@/domain/bar-count-units';
import {currentHumanAttribution} from './human-attribution-context';
import {isDeepStrictEqual} from 'node:util';

export const APAPACHO_INVENTORY_PROPERTY="8335835769864192";
export const inventoryProperty=()=>process.env.CLOUDBEDS_PROPERTY_ID||APAPACHO_INVENTORY_PROPERTY;
export function barInventoryScope(propertyId:string){
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(propertyId))throw new Error("Invalid inventory property.");
  return `bar-inventory-standard:${propertyId}`;
}
export function barInventoryAuthority(profile:AccessProfile,propertyId:string){
  const read=hasPropertyAccess(profile,propertyId)&&hasPermission(profile,"BAR_STOCK_VIEW");
  return {read,edit:read&&hasPermission(profile,"BAR_STANDARDS_EDIT"),publish:read&&hasPermission(profile,"STANDARD_PUBLISH")};
}
export function canEditBarInventoryThresholds(profile:AccessProfile,propertyId:string,user?:Pick<StoredUser,'role'|'active'>){
  return user?.active===true&&user.role==='Owner'&&barInventoryAuthority(profile,propertyId).edit;
}
export async function readBarInventoryStandard(propertyId:string){
  const scope=barInventoryScope(propertyId),document=await getSharedDocument(scope);
  // The legacy document belongs only to Apapacho. Never initialize from a browser cache.
  // Fail visibly until its bounded data migration has run; never hide real legacy values.
  if(!document&&propertyId===APAPACHO_INVENTORY_PROPERTY&&await getSharedDocument("bar-inventory-standard"))throw new Error("Bar Inventory property migration is required before this standard can be used.");
  return {propertyId,scope,revision:document?.revision??0,state:document?normalizeBarInventoryStandard(document.state):emptyBarInventoryStandardState,updatedAt:document?.updatedAt??null,updatedBy:document?.updatedBy??null};
}
export type BarInventoryCommand={action?:unknown;expectedRevision?:unknown;supplyUuid?:unknown;minimum?:unknown;ideal?:unknown;unit?:unknown;pricePerUnitConfirmed?:unknown;bottleQuote?:unknown};
function preserveUnitConfirmationRecords(supplyUuid:string){
  return(before:unknown,_submitted:unknown,attributed:unknown)=>{
    const original=before as BarInventoryStandardState,next=attributed as BarInventoryStandardState;
    if(!original?.published||!next?.published||!Array.isArray(original.history)||!Array.isArray(original.published.thresholds)||!Array.isArray(next.published.thresholds))throw Error('Saved unit history is malformed. Unit was not saved.');
    const previous=original.published.thresholds.filter(row=>row.supplyUuid===supplyUuid),confirmed=next.published.thresholds.filter(row=>row.supplyUuid===supplyUuid);
    if(previous.length!==1||confirmed.length!==1||!confirmed[0].unitConfirmation)throw Error('The exact unit confirmation is unavailable. Unit was not saved.');
    // Only the new published envelope and confirmation belong to this action.
    // Retain raw canonical containers, including duplicate legacy version IDs,
    // after normal human attribution and before the same revision-checked CAS.
    return{...next,draft:original.draft,history:[original.published,...original.history],published:{...next.published,thresholds:original.published.thresholds.map(row=>row.supplyUuid===supplyUuid?{...row,unitConfirmation:confirmed[0].unitConfirmation}:row)}};
  };
}
export async function changeBarInventoryStandard(propertyId:string,profile:AccessProfile,actor:string,command:BarInventoryCommand,user?:Pick<StoredUser,'role'|'active'>){
  const authority=barInventoryAuthority(profile,propertyId);
  if(!authority.read)return {status:403,error:"Bar inventory read access is required for this property."};
  if(!authority.edit)return {status:403,error:"Permission required: BAR_STANDARDS_EDIT."};
  if(command.action!=="SAVE"&&command.action!=="CONFIRM_UNIT"&&command.action!=="CONFIRM_PRICE")return {status:400,error:"Save MIN/PAR or confirm an approved purchasing unit or bottle quote for one supply."};
  if(command.action==='SAVE'&&!canEditBarInventoryThresholds(profile,propertyId,user))return {status:403,error:'Only an authenticated Owner can change MIN/PAR thresholds.'};
  if(!Number.isInteger(command.expectedRevision)||Number(command.expectedRevision)<0)return {status:400,error:"A valid saved revision is required."};
  const current=await readBarInventoryStandard(propertyId);
  if(current.revision!==command.expectedRevision)return {status:409,error:"Another user changed this property standard. Showing the saved values; review and retry.",current};
  const now=new Date().toISOString();let state:BarInventoryStandardState=current.state;
  const confirmationAction=command.action==='CONFIRM_UNIT'||command.action==='CONFIRM_PRICE';
  if(confirmationAction){
    if(propertyId!==APAPACHO_INVENTORY_PROPERTY||inventoryProperty()!==propertyId||typeof command.supplyUuid!=='string')return {status:400,error:'This unit confirmation is Apapacho-only.'};
    const target=barUnitConfirmationTargets[command.supplyUuid],identity=await currentHumanAttribution();
    if(!identity)return {status:503,error:'Authenticated human attribution is unavailable. Unit was not saved.'};
    if(!target||command.action==='CONFIRM_UNIT'&&(target.unit!==command.unit||typeof command.pricePerUnitConfirmed!=='boolean'))return {status:400,error:'Confirm only the exact approved supply and unit; do not infer a price basis.'};
    if(command.action==='CONFIRM_PRICE'&&(command.supplyUuid!==madrilenaSupply.uuid||!validBarBottleQuote(command.bottleQuote)))return {status:400,error:'Record a positive MXN bottle quote with at most two decimals and its evidence for the exact Madrileña supply.'};
    const snapshot=await getParrotInventorySnapshot(),rows=snapshot.items.filter(row=>row.uuid===command.supplyUuid),item=rows.length===1?rows[0]:null;
    const prior=state.published?.thresholds.find(row=>row.supplyUuid===command.supplyUuid);
    if(snapshot.source!=='parrot'||snapshot.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||snapshot.coverage.truncated||!item||item.supplyId!==target.supplyId||!prior||prior.supplyId!==target.supplyId)return {status:409,error:'The exact saved supply and its existing MIN/PAR must be verified before confirming units.'};
    const old=prior.unitConfirmation;
    if(command.action==='CONFIRM_PRICE'&&(!barConfirmedUnit(item,prior)||old?.unit!=='BOTTLE'||item.presentationToRecipeMultiplier!==1000||item.recipeUnit!=='MILLILITER'))return {status:409,error:'The saved bottle unit and original one-litre source conversion must be confirmed before saving its quote.'};
    const quote=command.action==='CONFIRM_PRICE'?command.bottleQuote as BarBottleQuote:old?.rawPresentationName===item.presentationName&&old.rawPresentationUnit===item.presentationUnit?old.bottleQuote:undefined;
    const confirmation={unit:command.action==='CONFIRM_PRICE'?'BOTTLE' as const:command.unit as BarCountUnit,confirmedAt:now,actor:identity,rawPresentationName:item.presentationName,rawPresentationUnit:item.presentationUnit,pricePerUnitConfirmed:command.action==='CONFIRM_PRICE'?old!.pricePerUnitConfirmed:command.pricePerUnitConfirmed as boolean,...(quote?{bottleQuote:{...quote,evidence:quote.evidence.trim()}}:{})};
    if(old&&old.unit===confirmation.unit&&old.pricePerUnitConfirmed===confirmation.pricePerUnitConfirmed&&old.rawPresentationName===confirmation.rawPresentationName&&old.rawPresentationUnit===confirmation.rawPresentationUnit&&isDeepStrictEqual(old.bottleQuote,confirmation.bottleQuote))return {status:200,document:current};
    const {thresholdChange:_previousNumericChange,...previousVersion}=state.published!;
    const published={...previousVersion,version:state.published!.version+1,updatedAt:now,publishedAt:now,publishedBy:actor,thresholds:state.published!.thresholds.map(row=>row.supplyUuid===command.supplyUuid?{...row,unitConfirmation:confirmation}:row)};
    state={...state,published,history:[state.published!,...state.history]};
  }else{
    if(typeof command.supplyUuid!=="string"||typeof command.minimum!=="number"||typeof command.ideal!=="number")return {status:400,error:"Supply, MIN and PAR are required."};
    // This Parrot integration is explicitly Apapacho-only. Other properties cannot
    // use its catalog to create operational policy.
    if(propertyId!==APAPACHO_INVENTORY_PROPERTY)return {status:400,error:"No inventory source is configured for this property."};
    const snapshot=await getParrotInventorySnapshot({onDemand:true}),item=snapshot.items.find(row=>row.uuid===command.supplyUuid);
    if(!item)return {status:400,error:"Supply was not found in this property's canonical inventory."};
    const result=saveBarInventoryThreshold(state,{supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,unitLabel:item.presentationName||item.presentationUnit||"presentation",minimum:command.minimum,ideal:command.ideal},propertyId,actor,now);
    if(!result.ok)return {status:400,error:result.error};state=result.state;
  }
  if(JSON.stringify(state)===JSON.stringify(current.state))return {status:200,document:current};
  const saved=await saveSharedDocument(current.scope,state,current.revision,actor,confirmationAction?preserveUnitConfirmationRecords(String(command.supplyUuid)):undefined);
  if(!saved.ok)return {status:409,error:"Another user changed this property standard. Review and retry.",current:await readBarInventoryStandard(propertyId)};
  if(confirmationAction){
    const confirmed=await readBarInventoryStandard(propertyId),actual=confirmed.state.published?.thresholds.find(row=>row.supplyUuid===command.supplyUuid)?.unitConfirmation,expected=state.published?.thresholds.find(row=>row.supplyUuid===command.supplyUuid)?.unitConfirmation;
    if(!isDeepStrictEqual(actual,expected)||!isDeepStrictEqual(confirmed.state.published?.thresholds,state.published?.thresholds)||!isDeepStrictEqual(confirmed.state.draft,current.state.draft)||!isDeepStrictEqual(confirmed.state.history,[current.state.published,...current.state.history]))return {status:503,error:'Unit save or history preservation is unconfirmed. Review saved state before retrying.'};
    return {status:200,document:confirmed};
  }
  return {status:200,document:{...saved.document,propertyId,state:normalizeBarInventoryStandard(saved.document.state)}};
}
