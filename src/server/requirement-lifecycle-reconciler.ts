import {activeRequirement,type Requirement} from "@/domain/requirement";
import {applyRequirementLifecycle,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {appendOperationalEvent,listRequirements} from "@/server/binding-store";
import {listRequirementLifecycleControls,updateRequirementLifecycleControl} from "@/server/requirement-lifecycle-store";

const SYSTEM="SYSTEM · Requirement lifecycle";

export async function reconcileRequirementLifecycleControls(requirements:Requirement[],at=new Date()){
  let controls=await listRequirementLifecycleControls();
  const propertyIds=[...new Set(requirements.map(row=>row.propertyId).filter(Boolean))];
  const retained=propertyIds.length===1?await listRequirements({propertyId:propertyIds[0],limit:1000}):requirements;
  const baseById=new Map([...retained,...requirements].map(row=>[row.id,row]));
  const effective=(id:string)=>{const base=baseById.get(id);return base?applyRequirementLifecycle(base,controls[id]):null;};
  const changedIds:string[]=[];
  for(const requirement of requirements){
    const control=controls[requirement.id];if(!control)continue;
    if(control.statusOverride==="DEFERRED"&&control.deferral&&Date.parse(control.deferral.scheduledAt)<=at.getTime()){
      const result=await updateRequirementLifecycleControl(requirement.id,SYSTEM,current=>current.statusOverride!=="DEFERRED"?current:{...current,statusOverride:current.dependencyIds.length?"WAITING_DEPENDENCY":"OPEN",updatedAt:at.toISOString()});
      if(result.changed){controls={...controls,[requirement.id]:result.control};changedIds.push(requirement.id);await appendOperationalEvent({propertyId:requirement.propertyId,eventType:"REQUIREMENT_DEFERRAL_DUE",source:"SYSTEM",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:applyRequirementLifecycle(requirement,result.control).assignedPersonId,actor:SYSTEM,correlationId:requirement.key,payload:{scheduledAt:control.deferral.scheduledAt,status:result.control.statusOverride||requirement.status}});}
    }
  }
  // Recompute after deferrals. Dependency truth must include terminal retained
  // Requirements; otherwise a prerequisite disappearing from the active queue
  // would look unresolved forever.
  for(const requirement of requirements){
    const control=controls[requirement.id];if(!control||control.statusOverride!=="WAITING_DEPENDENCY"||!control.dependencyIds.length)continue;
    const unresolved=control.dependencyIds.filter(id=>{const dependency=effective(id);return !dependency||activeRequirement(dependency);});
    if(unresolved.length===control.dependencyIds.length)continue;
    const result=await updateRequirementLifecycleControl(requirement.id,SYSTEM,current=>{
      const remaining=current.dependencyIds.filter(id=>unresolved.includes(id));
      return{...current,dependencyIds:remaining,statusOverride:remaining.length?"WAITING_DEPENDENCY":"OPEN",updatedAt:at.toISOString()};
    });
    if(result.changed){controls={...controls,[requirement.id]:result.control};changedIds.push(requirement.id);await appendOperationalEvent({propertyId:requirement.propertyId,eventType:result.control.dependencyIds.length?"REQUIREMENT_DEPENDENCY_PROGRESS":"REQUIREMENT_DEPENDENCIES_RESOLVED",source:"SYSTEM",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:applyRequirementLifecycle(requirement,result.control).assignedPersonId,actor:SYSTEM,correlationId:requirement.key,payload:{resolvedDependencyIds:control.dependencyIds.filter(id=>!result.control.dependencyIds.includes(id)),remainingDependencyIds:result.control.dependencyIds,status:result.control.statusOverride}});}
  }
  return{controls,changedIds};
}
