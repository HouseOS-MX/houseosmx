import type {WorkItem} from './handover-work';
import {programmingCheckKeys} from './frontdesk-programming';

export const deskCheckAnchor=(eventId:string,key:string)=>'desk-programme-'+encodeURIComponent(eventId)+'-'+key;

// The operating day runs through 06:59 of the next calendar date. Programming
// records, however, always belong to the calendar date of the occurrence.
export function nextMorningCheck(day:string,date?:string,start?:string){
 if(!start||!/^0[0-6]:[0-5]\d$/.test(start)||!date)return false;
 return Date.parse(date+'T00:00:00Z')===Date.parse(day+'T00:00:00Z')+86400000;
}

/** Use only after the caller has checked Front Desk, event and shift access.
 * The existing screen edits today's five programming flags, never plan actions. */
export function frontDeskEventHref(item:WorkItem,operatingDate:string){
 // An independently overridden handover deadline must never move a
 // Front Desk check away from the calendar occurrence it belongs to.
 if(item.source!=='Event')return null;
 const date=item.occurrenceDate??item.due?.slice(0,10);
 if(date!==operatingDate&&!nextMorningCheck(operatingDate,item.occurrenceDate,item.deskStart))return null;
 const match=/^event:([^:]+):check:([^:]+)$/.exec(item.id);
 if(!match||!programmingCheckKeys.some(key=>key===match[2]))return null;
 try{return '/app#'+deskCheckAnchor(decodeURIComponent(match[1]),match[2]);}
 catch{return null;}
}

/** Event Command is already scoped to a single occurrence by the route.
 * The Front Desk briefing and Go decision own two of the shared flags. */
export function eventWorkAnchor(kind:'action'|'check'|'extra'|'team',key:string):string{
 if(kind==='check'&&key==='brief')return eventWorkAnchor('team','Front Desk');
 return 'event-work-'+kind+'-'+encodeURIComponent(key);
}
