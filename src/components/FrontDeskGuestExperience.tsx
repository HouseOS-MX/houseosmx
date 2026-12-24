"use client";
import {useDeeperHouseRisk} from '@/lib/use-deeper-house-risk';
import type {ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {HouseGuestExperienceProvider,HouseGuestSignals} from './HouseGuestExperiencePulse';
import {HouseConditionCard,type HouseConditionSnapshot} from './HouseConditionCard';
import styles from './FrontDeskToday.module.css';
import {SourceBoundary} from './LoadingFeedback';
import type {OverviewSourceResult} from '@/domain/overview-source-result';
/** Existing reader ownership, shared presentation; no financial reader is mounted. */
export function FrontDeskGuestExperience({snapshot,source,children,preflights,outage}:{outage?:boolean;preflights?:import('@/domain/house-preflights').PreflightList;snapshot?:HouseConditionSnapshot|null;source?:OverviewSourceResult<unknown>;children?:ReactNode}){
 const {profile,verification}=useAccessSession();
 const verified=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192');
 const experienceAllowed=verified&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW');
 const conditionAllowed=verified&&hasPermission(profile,'HOUSE_STATE_VIEW');
 const risk=useDeeperHouseRisk(conditionAllowed);
 const condition=<HouseConditionCard preflights={preflights} deeperRisk={risk} {...snapshot} experienceAllowed={experienceAllowed} showUnconfirmedInstrument/>;
 const header=conditionAllowed?(
  <div className={styles.todayRow} data-frontdesk-today="">
   {source?<SourceBoundary available={outage} source={source} label="House condition">{condition}</SourceBoundary>:condition}
   {children}
  </div>
 ):children;
 const content=<>{header}{experienceAllowed?<HouseGuestSignals/>:<section className={`card ${styles.experience}`} aria-label="Guest experience restricted"><p className="policy">Guest Experience is unavailable with your current access.</p></section>}</>;
 return experienceAllowed?<HouseGuestExperienceProvider>{content}</HouseGuestExperienceProvider>:content;
}
