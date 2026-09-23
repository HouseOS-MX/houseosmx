import {buildAtlasContext,type AtlasAuthority,type AtlasInvestigationType} from '@/domain/atlas-context';
import type {ToolsState} from '@/domain/tools';
import {hasPermission,hasPropertyAccess,type Permission,type Position} from '@/config/access/permissions';
import {getSharedDocument,type StoredUser} from '@/server/house-store';
import {getOccurrenceEvidence} from '@/server/house-physics-store';
import {readPhysicsRegistry} from '@/server/house-physics-registry-store';
import {isPosition,resolvedAccessProfileForUser} from '@/server/access-control';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const actionPermissions:Array<[string,Permission]>=[['VIEW_CONTEXT','PHYSICS_VIEW'],['RECORD_EVENT_OBSERVATION','EVENT_EDIT'],['SUPERSEDE_EVENT_OBSERVATION','EVENT_PUBLISH'],['CLASSIFY_PHYSICS_EVIDENCE','PHYSICS_EVIDENCE_CLASSIFY'],['PROPOSE_PHYSICS_REVISION','PHYSICS_REVISION_PROPOSE'],['GOVERN_PHYSICS_REVISION','PHYSICS_GOVERN'],['EDIT_EVENT_PLAN','EVENT_EDIT'],['PUBLISH_EVENT_PLAN','EVENT_PUBLISH']];
const toolsState=(value:unknown):Partial<ToolsState>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Partial<ToolsState>:{};

export async function atlasAuthority(user:StoredUser):Promise<AtlasAuthority>{
 if(!isPosition(user.role))throw new Error('Atlas Context requires a governed House OS position.');
 const profile=await resolvedAccessProfileForUser(user);
 return{role:user.role as Position,propertyId:PROPERTY_ID,actionClasses:actionPermissions.map(([actionClass,permission])=>({actionClass,permission,available:Boolean(profile&&hasPropertyAccess(profile,PROPERTY_ID)&&hasPermission(profile,permission))})),limitations:['Authority is descriptive and does not execute actions.','All mutations remain protected by their existing permission checks.']};
}

export async function getAtlasContext(user:StoredUser,input:{investigationType:AtlasInvestigationType;occurrenceId:string;now?:string}){
 const [toolsDocument,evidence,registry,authority]=await Promise.all([getSharedDocument('tools'),getOccurrenceEvidence(input.occurrenceId),readPhysicsRegistry(),atlasAuthority(user)]);
 const tools=toolsState(toolsDocument?.state),event=(tools.calendarEvents||[]).find(row=>row.id===input.occurrenceId),plan=(tools.eventPlans||[]).find(row=>row.eventId===input.occurrenceId);
 if(!event||!plan||!evidence)return null;
 return buildAtlasContext({investigationType:input.investigationType,propertyId:PROPERTY_ID,occurrenceId:input.occurrenceId,now:input.now||new Date().toISOString(),event,plan,tools:{calendarEvents:tools.calendarEvents||[],eventPlans:tools.eventPlans||[],standards:tools.standards||[]},timeline:evidence.timeline,observations:evidence.observations,registry:registry.state,authority});
}

export async function listAtlasContextEvents(){const document=await getSharedDocument('tools'),tools=toolsState(document?.state);return (tools.calendarEvents||[]).filter(row=>row.type==='EVENT'||row.type==='ACTIVITY').sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title)).slice(0,50).map(row=>({id:row.id,title:row.title,date:row.date,type:row.type,status:row.status}));}
