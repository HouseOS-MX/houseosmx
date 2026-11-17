import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {liveSourceRefreshAllowed} from './live-source-policy';
import {refreshGuestDataCompletenessControl} from './guest-data-completeness-control';
import {readCurrentDobCoverage} from './cloudbeds-dob-coverage';
import {syncDobThreeSIfActivated} from './dob-three-s';
import {syncNationalityThreeSIfActivated} from './nationality-three-s';
import {syncBirthdayActivationIfActive} from './birthday-activation-three-s';
import {reconcileDeferredBirthdayPlans} from './guest-moment-service';

/** Existing governance order, owned by the existing property/source lease. */
export async function refreshScheduledGuestControls(dob:CloudbedsDobSnapshot){
 if(!liveSourceRefreshAllowed('CLOUDBEDS'))throw Error('Scheduled source capability required.');
 const guestDataControl=await refreshGuestDataCompletenessControl().catch(()=>null);
 const projection=await readCurrentDobCoverage(dob.date);
 const [dobThreeS,nationalityThreeS]=await Promise.all([syncDobThreeSIfActivated(dob,projection),syncNationalityThreeSIfActivated()]);
 await syncBirthdayActivationIfActive();
 await reconcileDeferredBirthdayPlans();
 return{guestDataControl,dobThreeS,nationalityThreeS};
}
