import type {CloudbedsWorkQueue} from './cloudbeds-work';

/** Cleaning renders every turnover plus Front Desk reconciliation, never normal
 * ARRIVAL_READY cards. Keep each retained record intact, with the original
 * source counts/clocks/physical and governance evidence. The full queue remains
 * available at the unchanged default read used by Front Desk. */
export function housekeepingQueueView<T extends CloudbedsWorkQueue>(queue:T):T{
 return {...queue,roomMoveDestinations:undefined,arrivalReadiness:queue.arrivalReadiness.filter(item=>item.kind!=='ARRIVAL_READY')};
}
