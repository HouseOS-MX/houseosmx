import type {CalendarEvent,EventPlan} from '@/domain/tools';

/** A mutation receipt alone cannot establish what another editor will read. */
export async function readEventCommandPlan(eventId:string,planId:string,minimumRevision=0):Promise<{event:CalendarEvent;plan:EventPlan;revision:number}>{
 const response=await fetch(`/api/events/${encodeURIComponent(eventId)}/execution`,{cache:'no-store'});
 const body=await response.json();
 if(!response.ok||!body.ok||body.event?.id!==eventId||body.plan?.eventId!==eventId||body.plan?.id!==planId||!Number.isSafeInteger(body.revision)||body.revision<minimumRevision)throw Error('Canonical occurrence readback is unavailable or older than the saved revision. Your entries are retained.');
 return body;
}
