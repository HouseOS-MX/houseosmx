import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {isAssignedEventLead} from './event-debrief-access';
import {STAFF_OVERVIEW_PROPERTY,staffOverviewAccess,type StaffProgramming} from './staff-overview';
import type {CalendarEvent,RosterPerson} from './tools';
import {canonicalStaffPerson} from './staff-identity';

/** Event Command displays event.owner from this same canonical occurrence.
 * EventPlan has no separate owner; its planning status is not occurrence publication.
 * This public owner summary already belongs to the authorized programming card.
 * Detailed-brief access remains separate, including its explicit Person link. */
export function publishedActivityBriefOwner(event:CalendarEvent,profile:AccessProfile,actor:{id:string;userCode:string},people:RosterPerson[],surface:'house'|'staff'='house'):StaffProgramming['activityBrief']{
 if(!hasPropertyAccess(profile,STAFF_OVERVIEW_PROPERTY)||!staffOverviewAccess(profile,surface).programming||!Array.isArray(people)||!event||event.type!=='ACTIVITY'||event.status!=='PUBLISHED'||event.briefArchive||event.recurrenceArchived||typeof event.id!=='string'||!event.id.trim()||typeof event.owner!=='string'||!event.owner.trim())return;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!Number.isFinite(Date.parse(event.date+'T12:00:00Z'))||new Date(event.date+'T12:00:00Z').toISOString().slice(0,10)!==event.date)return;
 const detailAllowed=(['EVENTS_VIEW','EVENT_EDIT','EVENT_PUBLISH','EVENT_PERFORMANCE_VIEW'] as const).some(p=>hasPermission(profile,p))||isAssignedEventLead(actor,event,people);
 const person=detailAllowed&&event.eventLeadPersonId?canonicalStaffPerson(people,event.eventLeadPersonId):null;
 const sameNamedPerson=person&&person.name.trim().toLocaleLowerCase()===event.owner.trim().toLocaleLowerCase();
 return{source:'PUBLISHED_DATED_BRIEF',propertyId:STAFF_OVERVIEW_PROPERTY,eventId:event.id,date:event.date,status:'PUBLISHED',owner:event.owner,...sameNamedPerson?{personId:person.id}:{}};
}
