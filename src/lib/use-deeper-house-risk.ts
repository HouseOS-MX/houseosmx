"use client";
import {useAccessSession} from '@/components/AccessGate';
import {useFrontDeskStartup} from './front-desk-startup';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from './client-security-context';
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from './use-overview-source';

export type DeeperHouseRisk={count:number|null;lastConfirmed:boolean};

function readCount(value:unknown){
  const count=(value as {atRisk?:unknown}|null)?.atRisk;
  if(count===null)return {atRisk:null};
  if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0)throw Error('Deeper House risk count unavailable.');
  return {atRisk:count};
}

export function useDeeperHouseRisk(enabled:boolean):DeeperHouseRisk{
  const {user,profile,verification}=useAccessSession();
  const allowed=enabled&&verification==='AUTHENTICATED'&&!!user&&!!profile
    &&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'OPERATIONS_VIEW');
  const {waiting}=useFrontDeskStartup();
  const source=useOverviewSource({deferred:waiting,
    key:'deeper-house-risk',url:'/api/deeper-house?view=risk-count',refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,
    enabled:allowed,accessScope:user?clientSecurityIdentity(user,profile):undefined,validate:readCount,
  });
  return {count:allowed?source.value?.atRisk??null:null,lastConfirmed:source.state==='LAST_CONFIRMED'};
}
