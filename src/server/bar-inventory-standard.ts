import {hasPermission,hasPropertyAccess,type AccessProfile} from "@/config/access/permissions";
import {beginBarInventoryDraft,discardBarInventoryDraft,emptyBarInventoryStandardState,normalizeBarInventoryStandard,publishBarInventoryDraft,removeBarInventoryDraftThreshold,setBarInventoryDraftThreshold,type BarInventoryStandardState} from "@/domain/bar-inventory-standard";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getParrotInventorySnapshot} from "@/server/parrot";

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
export async function readBarInventoryStandard(propertyId:string){
  const scope=barInventoryScope(propertyId),document=await getSharedDocument(scope);
  // The legacy document belongs only to Apapacho. Never initialize from a browser cache.
  // Fail visibly until its bounded data migration has run; never hide real legacy values.
  if(!document&&propertyId===APAPACHO_INVENTORY_PROPERTY&&await getSharedDocument("bar-inventory-standard"))throw new Error("Bar Inventory property migration is required before this standard can be used.");
  return {propertyId,scope,revision:document?.revision??0,state:document?normalizeBarInventoryStandard(document.state):emptyBarInventoryStandardState,updatedAt:document?.updatedAt??null,updatedBy:document?.updatedBy??null};
}
type Action="BEGIN"|"SAVE"|"CLEAR"|"DISCARD"|"PUBLISH";
export type BarInventoryCommand={action?:unknown;expectedRevision?:unknown;supplyUuid?:unknown;minimum?:unknown;ideal?:unknown};
export async function changeBarInventoryStandard(propertyId:string,profile:AccessProfile,actor:string,command:BarInventoryCommand){
  const authority=barInventoryAuthority(profile,propertyId);
  if(!authority.read)return {status:403,error:"Bar inventory read access is required for this property."};
  if(!["BEGIN","SAVE","CLEAR","DISCARD","PUBLISH"].includes(String(command.action)))return {status:400,error:"Unknown inventory standard action."};
  const action=command.action as Action;
  if(!(action==="PUBLISH"?authority.publish:authority.edit))return {status:403,error:`Permission required: ${action==="PUBLISH"?"STANDARD_PUBLISH":"BAR_STANDARDS_EDIT"}.`};
  if(!Number.isInteger(command.expectedRevision)||Number(command.expectedRevision)<0)return {status:400,error:"A valid saved revision is required."};
  const current=await readBarInventoryStandard(propertyId);
  if(current.revision!==command.expectedRevision)return {status:409,error:"Another user changed this property standard. Showing the saved values; review and retry.",current};
  const now=new Date().toISOString();let state:BarInventoryStandardState=current.state;
  if(action==="BEGIN")state=beginBarInventoryDraft(state,now);
  if(action==="DISCARD")state=discardBarInventoryDraft(state);
  if(action==="SAVE"){
    if(typeof command.supplyUuid!=="string"||typeof command.minimum!=="number"||typeof command.ideal!=="number")return {status:400,error:"Supply, MIN and PAR are required."};
    // This Parrot integration is explicitly Apapacho-only. Other properties cannot
    // use its catalog to create operational policy.
    if(propertyId!==APAPACHO_INVENTORY_PROPERTY)return {status:400,error:"No inventory source is configured for this property."};
    const snapshot=await getParrotInventorySnapshot(),item=snapshot.items.find(row=>row.uuid===command.supplyUuid);
    if(!item)return {status:400,error:"Supply was not found in this property's canonical inventory."};
    const result=setBarInventoryDraftThreshold(state,{supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,unitLabel:item.presentationName||item.presentationUnit||"presentation",minimum:command.minimum,ideal:command.ideal},now);
    if(!result.ok)return {status:400,error:result.error};state=result.state;
  }
  if(action==="CLEAR"){
    if(typeof command.supplyUuid!=="string"||!state.draft?.thresholds.some(row=>row.supplyUuid===command.supplyUuid))return {status:400,error:"Threshold was not found in the saved draft."};
    state=removeBarInventoryDraftThreshold(state,command.supplyUuid,now);
  }
  if(action==="PUBLISH"){
    // Publish reads the saved property draft, never a submitted browser snapshot.
    const result=publishBarInventoryDraft(state,actor,now);if(!result.ok)return {status:400,error:result.error};state=result.state;
  }
  if(JSON.stringify(state)===JSON.stringify(current.state))return {status:200,document:current};
  const saved=await saveSharedDocument(current.scope,state,current.revision,actor);
  if(!saved.ok)return {status:409,error:"Another user changed this property standard. Review and retry.",current:await readBarInventoryStandard(propertyId)};
  return {status:200,document:{...saved.document,propertyId,state:normalizeBarInventoryStandard(saved.document.state)}};
}
