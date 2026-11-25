import type {CalendarEvent} from '@/domain/tools';
import {eventBarServiceDate,type EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import {getArchivedParrotDays} from '@/server/parrot-history-read';
import {mexicoCalendarDate} from '@/server/parrot-date-coverage';

/** Read the same closed-day, coverage-checked canonical report used by Bar Pulse. No provider sync or event write. */
export async function getEventNightBarRevenue(event:CalendarEvent,now=new Date()):Promise<EventNightBarRevenue>{
 const serviceDate=eventBarServiceDate(event),basis='NET_FINISHED_ORDER_SALES' as const;
 const unknown=(explanation:string):EventNightBarRevenue=>({serviceDate,state:'UNKNOWN',basis,explanation});
 if(!serviceDate)return unknown('A valid dated Activity/Event is required to select its Parrot calendar service date. No Bar total is inferred.');
 const today=mexicoCalendarDate(now);
 if(!today||serviceDate>=today)return unknown('The Parrot service date has not closed. A running or future total is not full-night revenue.');
 try{
  const day=(await getArchivedParrotDays(serviceDate,serviceDate)).get(serviceDate);
  if(!day||!day.lastSyncAt||!Number.isFinite(day.revenue)||day.revenue<0)return unknown('No complete canonical Parrot report is available for this service date. Record a verified source and sales basis if available.');
  return {serviceDate,state:'VERIFIED_SOURCE',basis,explanation:`Full-night Bar uses the complete Parrot service date ${serviceDate}, 00:00–23:59 America/Mexico_City. This includes the whole Bar day, not just the Activity/Event hours. Activity times do not change this sales date; sales after midnight on the following date are not included.`,fact:{value:day.revenue,verification:'VERIFIED_SOURCE',revenueSalesBasis:basis,source:`Parrot closed service-date report · ${serviceDate} · net finished-order sales · America/Mexico_City`,actor:'SYSTEM · canonical Parrot report',recordedAt:day.lastSyncAt}};
 }catch{return unknown('Canonical Parrot report unavailable. No nightly total is inferred; an explicitly verified manual fact may be used.');}
}
