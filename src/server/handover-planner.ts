import {createHash} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {coverageClock} from '@/domain/house-coverage';
import {HANDOVER_PROPERTY,personalHandoverAccess} from '@/domain/handover-context';
import {handoverPlan,blockedPlan} from '@/domain/handover-plan';
import type {Requirement} from '@/domain/requirement';
import type {ToolsState} from '@/domain/tools';
import {accessWithAssignment} from './access-control';
import {listUserAccessAssignments} from './access-assignments';
import {listAllUsers,readSharedDocumentFields} from './house-store';
import {listCanonicalPeople,type CanonicalPerson} from './person-model';
import {getRequirementLifecycleControl} from './requirement-lifecycle-store';
import {applyRequirementLifecycle,requirementTransferPending} from '@/domain/requirement-lifecycle';

export async function readHandoverPlanner(profile:AccessProfile,directory?:CanonicalPerson[]){
 const [doc,access,users]=await Promise.all([
  readSharedDocumentFields('tools',['scheduleAssignments','schedulePublications','standingResponsibilityLinks']),
  listUserAccessAssignments(),listAllUsers()
 ]);
 if(!doc?.state||typeof doc.state!=='object')throw Error('Coverage is unavailable.');
 const state=doc.state as Partial<ToolsState>;
 const people=(directory??await listCanonicalPeople(users)).filter(p=>{
  const user=users.find(u=>u.id===p.auth?.userId);
  return user?.active&&personalHandoverAccess(accessWithAssignment(user,access[user.id]??null));
 });
 const clock=coverageClock();
 const viewSchedule=hasPermission(profile,'SCHEDULE_PROPERTY_VIEW')||hasPermission(profile,'HOUSE_COVERAGE_VIEW');
 return (work:Requirement)=>{
  const plan=work.policy.guestOperationalHandoff?blockedPlan('This handoff is managed in Guest Care.'):handoverPlan(work,state,people,clock,viewSchedule);
  const version=createHash('sha256').update(JSON.stringify([work.id,work.assignedPersonId,work.ownerFunction,plan])).digest('hex');
  return {...plan,version};
 };
}

// Re-read ownership, the published roster and recipient access before requesting a transfer.
export async function confirmHandoverRecipient(profile:AccessProfile,work:Requirement,id:string,version:unknown){
 if(work.propertyId!==HANDOVER_PROPERTY||!hasPropertyAccess(profile,work.propertyId)||
  !hasPermission(profile,'RESPONSIBLE_PERSON_SET')||!hasPermission(profile,'OPERATIONS_VIEW')||!hasPermission(profile,'HANDOVER_VIEW'))return false;
 const [planner,control]=await Promise.all([readHandoverPlanner(profile),getRequirementLifecycleControl(work.id)]);
 if(requirementTransferPending(control?.transfer))return false;
 const plan=planner(applyRequirementLifecycle(work,control));
 return plan.version===version&&plan.options.some(option=>option.id===id);
}
