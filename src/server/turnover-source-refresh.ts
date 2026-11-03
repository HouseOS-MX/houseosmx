import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {persistRoomMoveWorkInvalidations} from './room-move-work-state';
import {syncTurnoverThreeSIfActivated,degradedTurnoverGovernance} from './turnover-three-s';
/** Existing ordering/safeguards now run in the coordinated writer, not page GETs. */
export async function refreshTurnoverSource(queue:CloudbedsWorkQueue){
 await persistRoomMoveWorkInvalidations(queue.date,queue.turnover);
 try{await syncTurnoverThreeSIfActivated(queue);return queue;}
 catch(error){return{...queue,turnoverGovernance:degradedTurnoverGovernance(queue,error)};}
}
