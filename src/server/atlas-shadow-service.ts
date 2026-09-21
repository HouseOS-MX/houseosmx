import {ATLAS_TOOL_NAMES,type AtlasToolInput,type AtlasToolName,type AtlasToolResult} from '@/domain/atlas-tool-layer';
import {buildAtlasShadowResponse,type AtlasShadowResponse} from '@/domain/atlas-shadow';
import {buildAtlasModelBackedResponse,type AtlasModelBackedResponse} from '@/domain/atlas-model';
import type {AtlasContextPacket} from '@/domain/atlas-context';
import {atlasAccessAllowed} from '@/server/atlas-store';
import {executeAtlasTool} from '@/server/atlas-tool-layer';
import {AtlasModelProviderError,runAtlasModel} from '@/server/atlas-model-provider';
import type {StoredUser} from '@/server/house-store';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const MANAGEMENT_ROLES=new Set(['Owner','General Manager']);
export class AtlasShadowError extends Error{constructor(public code:'ATLAS_DISABLED'|'FORBIDDEN'|'INVALID_INPUT'|'CONTEXT_UNAVAILABLE'|'MODEL_NOT_CONFIGURED'|'MODEL_TIMEOUT'|'MODEL_API_FAILURE'|'MODEL_MALFORMED_OUTPUT'|'MODEL_TOOL_VIOLATION',message:string,public status:number){super(message)}}
export function atlasShadowGloballyEnabled(){return process.env.HOUSEOS_ATLAS_ENABLED!=='false'&&process.env.ATLAS_SHADOW_MODE_ENABLED!=='false'}
const string=(value:unknown,limit:number)=>typeof value==='string'?value.trim().slice(0,limit):'';

async function invoke(user:StoredUser,toolName:AtlasToolName,input:AtlasToolInput){return{toolName,result:await executeAtlasTool(user,{toolName,input})}}
export async function runAtlasShadow(user:StoredUser,raw:unknown):Promise<AtlasModelBackedResponse>{
 if(!atlasShadowGloballyEnabled())throw new AtlasShadowError('ATLAS_DISABLED','Atlas is disabled by the global kill switch.',503);
 if(!MANAGEMENT_ROLES.has(user.role)||!await atlasAccessAllowed(user.id,user.role))throw new AtlasShadowError('FORBIDDEN','Live Shadow Mode is available only to an authorized Owner or General Manager.',403);
 const row=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
 const question=string(row.question,2000),occurrenceId=string(row.occurrenceId,200),propertyId=string(row.propertyId,100)||PROPERTY_ID,asOf=string(row.asOf,100)||new Date().toISOString();
 if(!question||!occurrenceId||propertyId!==PROPERTY_ID||!Number.isFinite(Date.parse(asOf)))throw new AtlasShadowError('INVALID_INPUT','question, occurrenceId, the current property, and a valid asOf timestamp are required.',400);
 const input:AtlasToolInput={propertyId,occurrenceId,investigationType:'EVENT_SOCIAL_PERFORMANCE',asOf,limit:50};
 const contextCall=await invoke(user,'get_event_context',input);
 if(!contextCall.result.ok)throw new AtlasShadowError('CONTEXT_UNAVAILABLE',contextCall.result.error.message,contextCall.result.error.code==='CONTEXT_NOT_FOUND'?404:503);
 const packet=contextCall.result.data as AtlasContextPacket;
 const standardTools:AtlasToolName[]=['get_house_state','get_bar_state','get_relevant_physics','get_applicable_standards','get_comparables','get_missing_evidence','get_authority_context'];
 const toolResults=[contextCall];
 for(const toolName of standardTools)toolResults.push(await invoke(user,toolName,input));
 for(const physics of packet.physics.slice(0,3))toolResults.push(await invoke(user,'get_physics_evidence',{...input,propositionId:physics.propositionId,propositionVersion:physics.version,limit:20}));
 if(toolResults.some(row=>!ATLAS_TOOL_NAMES.includes(row.toolName)))throw new AtlasShadowError('CONTEXT_UNAVAILABLE','The typed tool boundary returned an unsupported tool.',503);
 const baseline=buildAtlasShadowResponse({question,packet,requestingRole:user.role as AtlasShadowResponse['requestingRole'],toolResults});
 try{const model=await runAtlasModel(baseline);return buildAtlasModelBackedResponse(baseline,model.draft,model.run)}catch(error){if(error instanceof AtlasModelProviderError)throw new AtlasShadowError(error.code,error.message,error.status);throw error}
}
