import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {CalendarEvent,EventPlan,RosterPerson} from '@/domain/tools';

type Actor={id:string;userCode:string};
const normalized=(value:string)=>value.trim().toLocaleLowerCase('en-US');

/** The occurrence owner is the existing Event Lead assignment. A role label,
 * a display name on a login, or an assignment supplied by a client is no grant. */
export function isAssignedEventLead(actor:Actor,event:CalendarEvent,people:RosterPerson[]){
 if(!['EVENT','ACTIVITY'].includes(event.type)||!event.owner?.trim())return false;
 const owners=people.filter(person=>normalized(person.name)===normalized(event.owner));
 if(owners.length!==1||!owners[0].active)return false;
 const owner=owners[0];
 if(owner.authUserId)return owner.authUserId===actor.id;
 return Boolean(actor.userCode&&owner.userCode===actor.userCode&&people.filter(person=>person.userCode===actor.userCode).length===1);
}

export function canEditEventDebrief(profile:AccessProfile,actor:Actor,event:CalendarEvent,plan:EventPlan,people:RosterPerson[],propertyId:string){
 if(!hasPropertyAccess(profile,propertyId))return false;
 return (hasPermission(profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')))||isAssignedEventLead(actor,event,people);
}
