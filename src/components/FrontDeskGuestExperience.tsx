"use client";
import type {ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {HouseGuestExperienceProvider,HouseGuestSignals} from './HouseGuestExperiencePulse';
import {HouseConditionCard,type HouseConditionSnapshot} from './HouseConditionCard';
import styles from './FrontDeskToday.module.css';
/** Existing reader ownership, shared presentation; no financial reader is mounted. */
export function FrontDeskGuestExperience({snapshot,children}:{snapshot?:HouseConditionSnapshot|null;children?:ReactNode}){
 const {profile,verification}=useAccessSession();
 const verified=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192');
 const experienceAllowed=verified&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW');
 const content=<>{verified&&<HouseConditionCard {...snapshot} experienceAllowed={experienceAllowed} showUnconfirmedInstrument/>}{children}{experienceAllowed?<HouseGuestSignals/>:<section className={`card ${styles.experience}`} aria-label="Guest experience restricted"><p className="policy">Guest Experience is unavailable with your current access.</p></section>}</>;
 return experienceAllowed?<HouseGuestExperienceProvider>{content}</HouseGuestExperienceProvider>:content;
}
