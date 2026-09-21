import {ATLAS_TOOL_NAMES,ATLAS_TOOL_REGISTRY,projectAtlasTool,validateAtlasToolInput,type AtlasToolName,type AtlasToolResult} from '@/domain/atlas-tool-layer';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {isPosition,resolvedAccessProfileForUser} from '@/server/access-control';
import {getAtlasContext} from '@/server/atlas-context-service';
import {readPhysicsRegistry} from '@/server/house-physics-registry-store';
import type {StoredUser} from '@/server/house-store';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const denied=(name:AtlasToolName,code:'FORBIDDEN'|'INVALID_INPUT'|'CONTEXT_NOT_FOUND'|'SOURCE_UNAVAILABLE'|'UNSUPPORTED_INVESTIGATION_TYPE',message:string):AtlasToolResult=>({ok:false,error:{code,message},meta:{toolName:name,version:1,readOnly:true,sourceAuthority:ATLAS_TOOL_REGISTRY.find(row=>row.name===name)?.sourceAuthority||[],generatedAt:new Date().toISOString(),truthStates:['OBSERVED','DERIVED','MANUAL','ESTIMATED','MISSING','UNKNOWN'],freshnessStates:['CURRENT','PROVISIONAL','LAST_CONFIRMED','CLOSED','INCOMPLETE','UNAVAILABLE','MISSING','UNKNOWN'],limit:0,returned:0,truncated:false,warnings:[]}});
const canUse=(profile:AccessProfile|null,name:AtlasToolName)=>{const definition=ATLAS_TOOL_REGISTRY.find(row=>row.name===name)!;return Boolean(profile&&hasPropertyAccess(profile,PROPERTY_ID)&&definition.requiredPermissions.every(permission=>hasPermission(profile,permission)));};

export async function atlasToolRegistryFor(user:StoredUser){const profile=await resolvedAccessProfileForUser(user);return ATLAS_TOOL_REGISTRY.filter(row=>canUse(profile,row.name));}

export async function executeAtlasTool(user:StoredUser,request:{toolName:unknown;input:unknown}):Promise<AtlasToolResult>{
 if(typeof request.toolName!=='string'||!ATLAS_TOOL_NAMES.includes(request.toolName as AtlasToolName))return denied('get_event_context','INVALID_INPUT','Unknown Atlas tool.');
 const name=request.toolName as AtlasToolName,validated=validateAtlasToolInput(request.input);
 if(!validated.ok)return denied(name,validated.message==='Unsupported investigation type.'?'UNSUPPORTED_INVESTIGATION_TYPE':'INVALID_INPUT',validated.message);
 if(validated.input.propertyId!==PROPERTY_ID)return denied(name,'INVALID_INPUT','The requested property does not match this House OS environment.');
 const profile=await resolvedAccessProfileForUser(user);if(!canUse(profile,name))return denied(name,'FORBIDDEN','The authenticated House OS actor is not authorized for this tool.');
 if(!isPosition(user.role))return denied(name,'FORBIDDEN','A governed House OS position is required.');
 try{
  const packet=await getAtlasContext(user,{investigationType:validated.input.investigationType,occurrenceId:validated.input.occurrenceId,now:validated.input.asOf});
  if(!packet)return denied(name,'CONTEXT_NOT_FOUND','Canonical event occurrence, EventPlan, or evidence context was not found.');
  const registry=name==='get_physics_evidence'?(await readPhysicsRegistry()).state:undefined,availableTools=ATLAS_TOOL_REGISTRY.filter(row=>canUse(profile,row.name)).map(row=>row.name);
  return projectAtlasTool(name,validated.input,packet,registry,user.role,availableTools);
 }catch{return denied(name,'SOURCE_UNAVAILABLE','A canonical House OS source was unavailable; no empty or zero substitute was returned.');}
}
