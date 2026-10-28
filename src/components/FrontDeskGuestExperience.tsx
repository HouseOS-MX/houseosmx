'use client';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {HouseGuestExperienceProvider,HouseGuestExperiencePulse,HouseGuestSignals} from './HouseGuestExperiencePulse';
import styles from './FrontDeskToday.module.css';
import overviewStyles from '@/app/operations/overview/overview.module.css';
/** Exact released presenters and server readers; page admission grants no additional disclosure. */
export function FrontDeskGuestExperience(){
 const {profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,'8335835769864192')||!hasPermission(profile,'HOUSE_OVERVIEW_VIEW'))return <section className={`card ${styles.experience}`} aria-label="Guest experience restricted"><p className="policy">Guest Experience is unavailable with your current access.</p></section>;
 return <HouseGuestExperienceProvider><HouseGuestSignals/><section className={`card ${overviewStyles.houseState}`} style={{gridColumn:'1 / -1'}} aria-label="Guest experience"><HouseGuestExperiencePulse/></section></HouseGuestExperienceProvider>;
}

