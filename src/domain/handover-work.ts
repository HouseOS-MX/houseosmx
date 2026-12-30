import type {Permission} from '@/config/access/permissions';

export type WorkSource = 'Requirement'|'Maintenance'|'Inspection'|'Cleaning'|'Guest Care'|'Bar'|'Purchasing'|'Shift'|'Event'|'Marketing'|'Training'|'House Manager'|'Other';
/** Internal projection. Never return this object directly to a client. Dates use ISO with offset, or CDMX wall time. */
export type WorkItem = {
 outcome?:string; ownerRole?:string;
 shiftOwnerId?:string|null;
 id:string; source:WorkSource; title:string; ownerId:string|null; department:string;
 due:string|null; createdAt:string|null; href:string|null;
 permission?:Permission; // required to open the source
 priority?:'CRITICAL'|'HIGH'|'NORMAL'|'LOW'; status?:string;
 requesterId?:string|null; nextId?:string|null; leadId?:string|null;
 gap?:string|null; blocked?:string|null; requirementId?:string; pastReminder?:string;
 // Link a source-specific row to a generic requirement without creating a second task.
 deskStart?:string; occurrenceDate?:string; briefingTeam?:string; sourceRef?:string; sensitive?:boolean; suggestedId?:string|null;
};
export type WorkRead = {items:WorkItem[]; issues:string[]};
export type WorkPerson = {id:string;name:string};
export type WorkView = 'mine'|'team'|'following'|'duty'|'house'|'front-desk';


export type WorkAction='assign'|'handoff'|'accept'|'decline'|'withdraw'|'block'|'resume'|'submit'|'verify'|'return'|'note'|'link'|'follow';
export const workGroups=['Urgent','Handoffs','Overdue','Blocked','Today','Waiting for verification','No deadline'] as const;
export type WorkRow={
 group?:typeof workGroups[number];
 scheduledOwner?:boolean;
 returnOwner?:string;
 managerSection?:{id:string;title:string};
 outcome?:string; ownerRole?:string;
 occurrenceDate?:string; briefingTeam?:string;
 key:string; version:string; source:WorkSource; title:string; department:string;
 owner:string; next:string|null; due:string|null; overdue:boolean; age:number|null; createdAt:string|null;
 views:WorkView[]; reports:string[]; status:string; priority:string; gap:string|null; blocked:string|null;
 requester:string|null; suggestion:string|null; href:string|null; requirementId:string|null; incoming:boolean;
 actions:WorkAction[]; history:{at:string;actor:string;label:string;note:string}[];
 closed:boolean; linked:boolean; linkedDay:string|null; period:'Current'|'Upcoming'|'Past events'|'Past reminders'|'History';
};
export type WorkBoard={
 missingManagers?:number;
 rows:WorkRow[]; views:WorkView[]; issues:string[]; team:WorkPerson[]; recipients:WorkPerson[];
 day:string; canCreate:boolean; bound:boolean; now:string;
};
export const viewLabels:Record<WorkView,string>={mine:'My work',team:'My team',following:'Following',duty:'On duty',house:'House','front-desk':'Front Desk'};
export const actionLabels:Record<WorkAction,string>={
 assign:'Assign',handoff:'Request handoff',accept:'Accept handoff',decline:'Decline',withdraw:'Withdraw request',
 block:'Flag blocker',resume:'Clear blocker',submit:'Submit result',verify:'Verify and close',return:'Send back',note:'Add update',link:'Link to this day',follow:'Follow'
};
