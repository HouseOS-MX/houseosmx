import {untouchedAutomaticRoomMoveTask} from '@/domain/commissioning-room-move';
import {automaticReminderWithoutGuestWork} from '@/domain/front-desk-guest-follow-up';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {Requirement} from '@/domain/requirement';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';
import type {GuestCase} from '@/domain/types';
import {listAllRequirements} from './binding-store';

function matchesReminder(requirement:Requirement,row:GuestCase){
 const standard=row.category==='Room move turnover'?'std-frontdesk-room-move-turnover'
  :row.category==='No-show'?'std-frontdesk-noshow':undefined;
 return Boolean(standard&&!row.cleaningObstruction&&requirement.propertyId===HANDOVER_PROPERTY&&requirement.source==='GUEST'
  &&requirement.subjectType==='GUEST_CASE'&&requirement.subjectId===row.id&&requirement.sourceRef===row.id
  &&(!requirement.guestCaseId||requirement.guestCaseId===row.id)&&requirement.policy.source==='PUBLISHED_STANDARD'
  &&requirement.policy.standardId===standard);
}

/** Only routine guest reminders already filed as history can leave this projection. */
export async function handoverGuestHistory(requirements:Requirement[],context:RequirementCurrentContext){
 const historicalIds=new Set<string>(),unconfirmedIds=new Set<string>();
 const cases=new Map<string,GuestCase|null>();
 for(const row of context.guestCases)cases.set(row.id,cases.has(row.id)?null:row);
 const arrivalContext={operatingDate:context.operatingDate,source:context.noShowSource,at:context.at};
 const unworked=(requirement:Requirement)=>requirement.status==='OPEN'&&!requirement.assignedPersonId&&!requirement.evidenceIds.length
  &&!requirement.verification&&!requirement.satisfiedAt&&!requirement.relatedRequirementIds?.length&&!context.controls?.[requirement.id]
  &&!requirement.eventId&&!requirement.maintenanceId&&!requirement.policy.creationIssue&&!requirement.policy.deadlineIssue
  &&!context.tasks?.some(task=>(task.requirementId===requirement.id||task.sourceRef===requirement.id)
    &&!untouchedAutomaticRoomMoveTask(task,requirement.id,requirement.policy.checklistId));
 function historical(row:GuestCase,linked:Requirement[]){
  const {treatment}=guestCareQueueTreatment(row,linked,arrivalContext);
  if(treatment==='RETAINED_NO_SHOW')return automaticReminderWithoutGuestWork(row,arrivalContext);
  return treatment==='ROOM_MOVE_HISTORY'||treatment==='COMMISSIONING_HISTORY';
 }
 const candidates=new Map<string,Set<string>>();
 for(const requirement of requirements){
  const row=cases.get(requirement.sourceRef);
  if(!row||!matchesReminder(requirement,row)||!unworked(requirement)||!historical(row,[requirement]))continue;

  const group=candidates.get(row.id)??new Set<string>();
  group.add(requirement.id);
  candidates.set(row.id,group);
 }
 // The current population can omit terminal siblings. Guest Care reads both
 // exact link fields, including history, before declaring that a case is history.
 const caseIds=[...candidates.keys()];
 for(let offset=0;offset<caseIds.length;offset+=30){
  const batch=caseIds.slice(offset,offset+30);
  let linked:Requirement[];
  try{linked=await listAllRequirements({propertyId:HANDOVER_PROPERTY,linkedGuestCaseIds:batch});}
  catch{
   for(const caseId of batch)for(const id of candidates.get(caseId)!)unconfirmedIds.add(id);
   continue;
  }
  for(const caseId of batch){
   const siblings=linked.filter(r=>r.propertyId===HANDOVER_PROPERTY&&(r.sourceRef===caseId||r.guestCaseId===caseId));
   const row=cases.get(caseId)!;
   if(!siblings.every(unworked)||!historical(row,siblings))continue;
   for(const id of candidates.get(caseId)!){
    const saved=siblings.find(r=>r.id===id);
    if(saved&&matchesReminder(saved,row))historicalIds.add(id);

    else unconfirmedIds.add(id);
   }
  }
 }
 return{historicalIds,unconfirmedIds};
}
