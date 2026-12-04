"use client";
import type {ReactNode} from 'react';
import type {StaffOverview} from '@/domain/staff-overview';
import {HouseCoverage} from './HouseCoverage';
import {LoadingCard} from './LoadingFeedback';
import {Card} from './Primitives';

export type HouseTeamSnapshot=Pick<StaffOverview,'propertyId'|'operatingDate'|'operatingDateConfirmed'|'programming'|'coverage'>;

export function PublishedHouseTeam({data,surface='house',loading=false,programmingPending=false,showProgramming,failed,children}:{
 data?:HouseTeamSnapshot|null;surface?:'house'|'staff';loading?:boolean;programmingPending?:boolean;showProgramming:boolean;failed:boolean;children?:ReactNode;
}){
 if(loading)return <LoadingCard label="House coverage"/>;
 if(!data?.coverage?.data)return <Card title="House coverage"><p>Saved coverage is unavailable. No unassigned conclusion is drawn.</p></Card>;
 const programming=data.programming;
 const activitySource=showProgramming?{
  propertyId:data.propertyId,date:data.operatingDateConfirmed?data.operatingDate:'',pending:programmingPending,
  section:failed&&programming?.state==='CURRENT'?{...programming,state:'LAST_CONFIRMED' as const}:programming,
 }:undefined;
 return <HouseCoverage surface={surface} projection={data.coverage.data} activitySource={activitySource}
  operatingDate={data.coverage.date||data.operatingDate} currentSource={data.coverage.state==='CURRENT'&&!failed}
  assignments={[]} scheduleStatus="DRAFT">{children}</HouseCoverage>;
}
