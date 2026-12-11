"use client";
import {staffOverviewAccess} from '@/domain/staff-overview';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from '@/lib/use-overview-source';
import {useAccessSession} from './AccessGate';
import {HouseCoverage} from './HouseCoverage';
import {useFrontDeskStartup} from '@/lib/front-desk-startup';
import {PublishedHouseTeam,type HouseTeamSnapshot} from './PublishedHouseTeam';

export function FrontDeskHouseTeam({date}:{date:string}){
 const {user,profile,verification}=useAccessSession();
 const access=staffOverviewAccess(profile,'house');
 const authorized=verification==='AUTHENTICATED'&&access.coverage;
 const {waiting}=useFrontDeskStartup();
 const source=useOverviewSource<HouseTeamSnapshot>({deferred:waiting,
  key:'front-desk-house-team:'+date,url:'/api/operations/staff-overview?sections=house-team',
  enabled:authorized&&access.schedule,accessScope:clientSecurityIdentity(user,profile),refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,
 });
 if(!authorized)return null;
 // A coverage-only viewer can still read standing responsibilities.
 if(!access.schedule)return <HouseCoverage operatingDate={date} assignments={[]} scheduleStatus="DRAFT"/>;
 return <PublishedHouseTeam data={source.value} showProgramming={access.programming}
  failed={source.latestAttempt==='FAILED'} loading={!source.value&&!source.latestAttempt}/>;
}
