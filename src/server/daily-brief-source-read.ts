import {getCanonicalCloudbedsToday} from '@/server/cloudbeds-sync';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {getCloudbedsRoomMoveLedger} from '@/server/room-move-store';
import {roomMovesForOperatingDate} from '@/domain/room-move';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {getSharedDocument} from '@/server/house-store';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {getRetainedControlQueue} from '@/server/control-engine';
import {getThreeSAlerts} from '@/server/three-s-read';

/** Brief selection must not reconcile or resolve operational records. Inject
 * the read-only queue into both current-demand and retained-control reads. */
export async function readDailyBriefSources(){
 const today=await getCanonicalCloudbedsToday();
 const [late,ledger,threeS]=await Promise.all([getSharedDocument(lateCheckoutScope(today.data.date)),getCloudbedsRoomMoveLedger(),getThreeSAlerts('publication')]);
 const queue={...buildCloudbedsOperationsQueue(today.data,{lateCheckoutState:late?.state,roomMoves:roomMovesForOperatingDate(ledger,today.data.date),sourceConfirmation:{at:today.sync.syncedAt,current:today.sync.freshness==='LIVE'}}),sourceFreshness:today.sync.freshness};
 const population=await getCurrentRequirementPopulation({today,queue});
 const control=await getRetainedControlQueue({population});
 return{threeS,control,queue};
}
