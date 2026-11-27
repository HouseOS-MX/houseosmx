'use client';
import {useCallback,useEffect,useState} from 'react';
import {beginTeamExperience,finishTeamExperienceVisible,teamExperience,type ExperienceFlow,type ExperienceMetric,type ExperienceOutcome,type ExperienceToken} from './team-experience';

type Feedback={token:ExperienceToken;outcome:Exclude<ExperienceOutcome,'PENDING'>;shown?:()=>boolean};

/** Diagnostic only. Call begin at the accepted user action; enqueue only beside
 * its matching visible feedback. Business proof remains the caller's authority.
 * A queue preserves separate concurrent actions committed in the same render. */
export function useTeamExperienceAction(flow:ExperienceFlow){
 const [feedback,setFeedback]=useState<Feedback[]>([]);
 const tapTime=useCallback(()=>{if(!teamExperience.snapshot().enabled)return;try{return performance.now()}catch{return undefined}},[]);
 const begin=useCallback((metric:ExperienceMetric='SAVE',startTime?:number)=>beginTeamExperience(flow,metric,{basis:'TAP',startTime}),[flow]);
 const visible=useCallback((token:ExperienceToken|null,outcome:Feedback['outcome'],shown?:()=>boolean)=>{if(token)setFeedback(current=>[...current,{token,outcome,shown}]);},[]);
 useEffect(()=>{
  if(!feedback.length)return;
  for(const item of feedback)try{if(!item.shown||item.shown())finishTeamExperienceVisible(item.token,item.outcome)}catch{/* Diagnostics cannot affect work. */}
  setFeedback(current=>current.filter(item=>!feedback.includes(item)));
 },[feedback]);
 return {begin,visible,tapTime};
}
