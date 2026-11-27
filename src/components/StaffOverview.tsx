'use client';
import ContextualHandover from './ContextualHandover';
import {PageHeader} from './Primitives';
import {HouseGuestExperienceSnapshotProvider} from './HouseGuestExperiencePulse';
import {OverviewOperationalSurface,useOperationalOverview} from './OverviewOperationalSurface';
import {teamExperienceShiftState,useTeamExperienceScreen} from '@/lib/use-team-experience-screen';

export function StaffOverviewPage(){
 const {source,weather,allowed}=useOperationalOverview('staff'),data=source.value??undefined;
 const timing=teamExperienceShiftState(allowed,data,source.latestAttempt);useTeamExperienceScreen('SHIFT',timing.usable,timing.unavailable);
 if(!allowed)return <div className="page"><section className="card"><h1>Staff overview</h1><p role="status">Protected information cleared. Current property authorization must be verified.</p></section></div>;
 return <HouseGuestExperienceSnapshotProvider section={data?.pendingSections?.includes('experience')?undefined:data?.experience}><div className="page overview311"><PageHeader eyebrow="House command · live context + closed comparison" title="Staff overview" right={<>TODAY = OPERATE · YESTERDAY = LEARN<br/>Cloudbeds + House OS + House Calendar · {data?.operatingDateConfirmed?data.operatingDate:source.latestAttempt===null?'Loading operating date…':'Operating date unavailable'}</>}/><ContextualHandover context="personal"/><OverviewOperationalSurface surface="staff" data={data} source={source} weather={weather}/></div></HouseGuestExperienceSnapshotProvider>;
}
