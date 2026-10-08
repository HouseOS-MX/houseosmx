import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {CalendarEvent,EventPlan,RosterPerson} from '@/domain/tools';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';

type Actor={id:string;userCode:string};

/** Only the canonical occurrence's explicit Person assignment grants lead access.
 * Owner text remains a display snapshot and never establishes identity. */
export function isAssignedEventLead(actor:Actor,event:CalendarEvent,people:RosterPerson[]){
 if(!['EVENT','ACTIVITY'].includes(event.type)||!event.eventLeadPersonId)return false;
 return explicitPersonForAuthUser(people,actor.id,actor.userCode)?.id===event.eventLeadPersonId;
}

export function canEditEventDebrief(profile:AccessProfile,actor:Actor,event:CalendarEvent,plan:EventPlan,people:RosterPerson[],propertyId:string){
 if(!hasPropertyAccess(profile,propertyId))return false;
 return (hasPermission(profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')))||isAssignedEventLead(actor,event,people);
}
