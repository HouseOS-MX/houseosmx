import type {TrainingProgressStatus} from './tools';

export type TrainingPhase='open'|'finished'|'unassigned';
export function trainingPhase(status?:TrainingProgressStatus):TrainingPhase{
  if(!status)return 'unassigned';
  return status==='COMPLETED'||status==='OBSERVED'||status==='CERTIFIED'?'finished':'open';
}

/** Call with the modules visible to this viewer for one person and program. */
export function trainingSummary(statuses:(TrainingProgressStatus|undefined)[]){
  const counts={open:0,finished:0,unassigned:0,certified:0,assigned:0};
  for(const status of statuses){
    counts[trainingPhase(status)]++;
    if(status)counts.assigned++;
    if(status==='CERTIFIED')counts.certified++;
  }
  return counts;
}
