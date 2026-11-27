'use client';
import {useCallback,useEffect,useState} from 'react';
import {beginTeamExperience,finishTeamExperienceVisible,type ExperienceFlow,type ExperienceMetric,type ExperienceOutcome,type ExperienceToken} from './team-experience';

type Feedback={token:ExperienceToken;outcome:Exclude<ExperienceOutcome,'PENDING'>};

/** Diagnostic only. Call begin at the accepted user action; enqueue only beside
 * its matching visible feedback. Business proof remains the caller's authority.
 * A queue preserves separate concurrent actions committed in the same render. */
export function useTeamExperienceAction(flow:ExperienceFlow){
 const [feedback,setFeedback]=useState<Feedback[]>([]);
 const begin=useCallback((metric:ExperienceMetric='SAVE')=>beginTeamExperience(flow,metric,{basis:'TAP'}),[flow]);
 const visible=useCallback((token:ExperienceToken|null,outcome:Feedback['outcome'])=>{if(token)setFeedback(current=>[...current,{token,outcome}]);},[]);
 useEffect(()=>{
  if(!feedback.length)return;
  for(const item of feedback)finishTeamExperienceVisible(item.token,item.outcome);
  setFeedback(current=>current.filter(item=>!feedback.includes(item)));
 },[feedback]);
 return {begin,visible};
}
