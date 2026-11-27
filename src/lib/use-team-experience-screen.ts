'use client';
import {useEffect,useRef,useSyncExternalStore} from 'react';
import {beginTeamExperienceScreen,finishTeamExperienceVisible,teamExperience,type ExperienceFlow,type ExperienceToken} from './team-experience';
import type {StaffOverview} from '@/domain/staff-overview';
/** Coverage populated in the authorized shift screen; placeholders/errors never count. */
export function teamExperienceShiftState(allowed:boolean,data:Pick<StaffOverview,'operatingDateConfirmed'|'pendingSections'|'coverage'>|undefined,attempt:string|null){
 const populated=Boolean(allowed&&attempt!=='FAILED'&&data?.operatingDateConfirmed&&!data.pendingSections?.includes('coverage')&&data.coverage.data&&!['UNAVAILABLE','RESTRICTED'].includes(data.coverage.state));
 return {usable:populated,unavailable:!allowed||attempt==='FAILED'||Boolean(data&&!data.pendingSections?.includes('coverage')&&!populated)};
}
/** usable means populated, authorized controls/content; never loading/error text. */
export function useTeamExperienceScreen(flow:ExperienceFlow,usable:boolean,unavailable=false){
 useSyncExternalStore(teamExperience.subscribe,teamExperience.version,()=>0);
 const state=teamExperience.snapshot(),attempt=useRef<{generation:number;flow:ExperienceFlow;token:ExperienceToken|null;finished:boolean}|null>(null);
 useEffect(()=>{if(!state.enabled)return;
  if(!attempt.current||attempt.current.generation!==state.generation||attempt.current.flow!==flow)attempt.current={generation:state.generation,flow,token:beginTeamExperienceScreen(flow),finished:false};
  if(!attempt.current.finished&&(usable||unavailable)){attempt.current.finished=true;finishTeamExperienceVisible(attempt.current.token,usable?'CONFIRMED':'UNAVAILABLE');}
 },[flow,usable,unavailable,state.enabled,state.generation]);
}
