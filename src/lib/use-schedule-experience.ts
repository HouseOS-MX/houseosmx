'use client';
import {useEffect,useRef} from 'react';
import {usePathname} from 'next/navigation';
import type {ScheduleSaveFeedback} from './schedule-save-recovery';
import type {ExperienceToken} from './team-experience';
import {useTeamExperienceAction} from './use-team-experience-action';

/** Same deliberate Schedule action through canonical checking. No stored intent,
 * recovery reads, or automatic reopen proof belongs to diagnostics. */
export function useScheduleExperience(feedback:ScheduleSaveFeedback){
 const action=useTeamExperienceAction('SHIFT'),token=useRef<ExperienceToken|null>(null),pathname=usePathname();
 const start=()=>{token.current=action.begin();};
 useEffect(()=>{
  const original=token.current;if(!original||pathname!=='/tools/schedule')return;
  // A final "Saved after checking" notice also preserves the uncertainty when
  // React batches the intermediate checking label into that final render.
  if(feedback.recovered)action.visible(original,'UNCONFIRMED');
  if(feedback.phase==='CONFIRMED')action.visible(original,'CONFIRMED');
  else if(feedback.phase==='UNCONFIRMED')action.visible(original,'UNCONFIRMED');
  else if(feedback.phase==='REJECTED')action.visible(original,'FAILED');
 },[feedback,pathname]);
 return start;
}
