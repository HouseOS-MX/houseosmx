import type {CalendarEvent,EventPlan,EventDepartmentWork,RosterPerson,MarketingItem} from './tools';
import type {EventNightBarRevenue} from './event-night-bar-revenue';
import type {Requirement} from './requirement';
import type {OperationalEvent} from '@/server/binding-store';
export type EventBriefCore={ok:true;revision:number;contextVersion:string;event:CalendarEvent;plan:EventPlan|null;approvedActions:EventDepartmentWork[];canEditDebrief:boolean;canExecuteAssignedActions:boolean;debriefPeople:RosterPerson[]};
export type EventBriefContext={ok:true;revision:number;contextVersion:string;eventId:string;planId:string|null;date:string;nightBarRevenue:EventNightBarRevenue;requirements:Requirement[]|null;requirementsState:'AVAILABLE'|'UNAVAILABLE';requirementCounts:{open:number;critical:number;high:number;waitingVerification:number}|null;marketing:MarketingItem[]|null};
export type EventBriefHistory={ok:true;revision:number;eventId:string;planId:string|null;date:string;history:OperationalEvent[]};
