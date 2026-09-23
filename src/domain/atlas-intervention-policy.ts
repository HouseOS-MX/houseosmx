import type {Permission,Position} from '@/config/access/permissions';
import type {AtlasAuthority} from '@/domain/atlas-context';

export const ATLAS_INTERVENTION_DISPOSITIONS=['OBSERVE','INVESTIGATE','RECONCILE','ESCALATE','NO_INTERVENTION'] as const;
export type AtlasInterventionDisposition=typeof ATLAS_INTERVENTION_DISPOSITIONS[number];
export const ATLAS_AUTHORITY_STATES=['ESTABLISHED','INSUFFICIENT','AMBIGUOUS','UNAUTHORIZED','NOT_REQUIRED'] as const;
export type AtlasAuthorityState=typeof ATLAS_AUTHORITY_STATES[number];
export type AtlasInterventionAuthority={owner:Position|'UNESTABLISHED';requiredActionClass:string|null;requiredPermission:Permission|null;state:AtlasAuthorityState;escalationRequired:boolean};
export type AtlasInterventionPolicy={disposition:AtlasInterventionDisposition;statement:string;certainty:'KNOWN'|'PROBABLE_UNVERIFIED'|'CONFLICTING'|'STALE'|'INSUFFICIENT'};

export type AtlasInterventionPolicyInput={
 question:string;
 failedTools:string[];
 conflictVariables:string[];
 missingVariables:string[];
 barStateFreshness:string;
 blockedWork:Array<{task:string}>;
 missedMeasures:string[];
};

const safetyCritical=(value:string)=>/(?:safe|safety|security|emergency|hazard|readiness)/i.test(value);
const requestsExecution=(value:string)=>/(?:\b(?:create|assign|execute|perform|change|intervene|intervention)\b.*\b(?:now|immediately)\b|\b(?:change|intervention)\b)/i.test(value);

export function deriveAtlasInterventionPolicy(input:AtlasInterventionPolicyInput):AtlasInterventionPolicy{
 const safetyBlocks=input.blockedWork.filter(row=>safetyCritical(row.task));
 if(safetyBlocks.length)return{disposition:'ESCALATE',certainty:'INSUFFICIENT',statement:`Escalate the blocked safety-readiness work to authorized management for review (${safetyBlocks.slice(0,3).map(row=>row.task).join('; ')}). This is a recommendation only; Atlas did not execute or assign the intervention.`};
 if(input.failedTools.length)return{disposition:'NO_INTERVENTION',certainty:'INSUFFICIENT',statement:`Do not make an operational change from this answer. Restore or verify ${input.failedTools.join(', ')} and rerun the same question; the bounded evidence path is incomplete.`};
 if(input.conflictVariables.length)return{disposition:'RECONCILE',certainty:'CONFLICTING',statement:`Reconcile the conflicting ${input.conflictVariables.slice(0,3).join(', ')} records with their source owners before attributing a cause or changing the event.`};
 if(requestsExecution(input.question)&&!input.blockedWork.length&&!input.missedMeasures.length)return{disposition:'NO_INTERVENTION',certainty:'INSUFFICIENT',statement:'No operational intervention or assignment is justified from the current bounded evidence. An authorized human may reconsider after the stated evidence gaps are resolved.'};
 if(input.missingVariables.length){const variables=[...new Set(input.missingVariables.slice(0,5))];return{disposition:'INVESTIGATE',certainty:'INSUFFICIENT',statement:`Collect or verify ${variables.join(', ')} first. Use the result to decide whether a management intervention is justified; do not treat the current gaps as zero.`};}
 if(['UNAVAILABLE','INCOMPLETE','LAST_CONFIRMED','PROVISIONAL','UNKNOWN','MISSING'].includes(input.barStateFreshness))return{disposition:'INVESTIGATE',certainty:'STALE',statement:'Verify the current Bar source and timestamp before judging pace. Keep the event unchanged until current Bar decomposition and social participation evidence can be compared.'};
 if(input.blockedWork.length)return{disposition:'INVESTIGATE',certainty:'PROBABLE_UNVERIFIED',statement:`Management should inspect the blocked planned work first (${input.blockedWork.slice(0,3).map(row=>row.task).join('; ')}), then verify the current social and Bar observations before choosing an intervention.`};
 if(input.missedMeasures.length)return{disposition:'INVESTIGATE',certainty:'PROBABLE_UNVERIFIED',statement:`Investigate the missed recorded measure${input.missedMeasures.length>1?'s':''} (${input.missedMeasures.slice(0,3).join(', ')}) against current participation, host interaction, and Bar decomposition. This supports investigation, not a causal claim.`};
 return{disposition:'NO_INTERVENTION',certainty:'PROBABLE_UNVERIFIED',statement:'Continue the current plan while management verifies the next due observation and compares event participation with the freshest available Bar decomposition. No operational change is justified by the current evidence alone.'};
}

export function atlasInterventionRequirement(value:AtlasInterventionDisposition):{actionClass:string;permission:Permission}|null{
 return value==='OBSERVE'||value==='INVESTIGATE'?{actionClass:'VIEW_CONTEXT',permission:'PHYSICS_VIEW'}:value==='RECONCILE'?{actionClass:'RECORD_EVENT_OBSERVATION',permission:'EVENT_EDIT'}:value==='ESCALATE'?{actionClass:'EDIT_EVENT_PLAN',permission:'EVENT_EDIT'}:null;
}

export function resolveAtlasInterventionAuthority(authority:AtlasAuthority,requestingRole:Position,propertyId:string,value:AtlasInterventionDisposition):AtlasInterventionAuthority{
 if(!['Owner','General Manager'].includes(requestingRole)||authority.role!==requestingRole||authority.propertyId!==propertyId)return{owner:'UNESTABLISHED',requiredActionClass:null,requiredPermission:null,state:'UNAUTHORIZED',escalationRequired:true};
 const required=atlasInterventionRequirement(value);if(!required)return{owner:requestingRole,requiredActionClass:null,requiredPermission:null,state:'NOT_REQUIRED',escalationRequired:false};
 const matches=authority.actionClasses.filter(row=>row.actionClass===required.actionClass&&row.permission===required.permission),states=new Set(matches.map(row=>row.available));
 if(matches.length>1&&states.size>1)return{owner:'UNESTABLISHED',requiredActionClass:required.actionClass,requiredPermission:required.permission,state:'AMBIGUOUS',escalationRequired:true};
 if(matches.length===1&&matches[0].available)return{owner:requestingRole,requiredActionClass:required.actionClass,requiredPermission:required.permission,state:'ESTABLISHED',escalationRequired:value==='ESCALATE'};
 return{owner:'UNESTABLISHED',requiredActionClass:required.actionClass,requiredPermission:required.permission,state:'INSUFFICIENT',escalationRequired:true};
}

export function atlasReplayExpectationMatches(value:AtlasInterventionDisposition,expected:'INVESTIGATE'|'ESCALATE'|'NO_INTERVENTION'|'ANY_READ_ONLY'){
 return expected==='ANY_READ_ONLY'||expected==='INVESTIGATE'&&['OBSERVE','INVESTIGATE','RECONCILE'].includes(value)||expected===value;
}
