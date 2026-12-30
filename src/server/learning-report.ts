import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {localDate} from '@/domain/house-scorecard';
import {learningRanges,type LearningContext,type LearningItem,type LearningPeriod,type LearningReport} from '@/domain/learning-report';
import {reportingDates} from '@/domain/reporting-period';
import {latestPublished,programName,standardForTraining,standardReview} from '@/domain/training-library';
import type {ToolsState} from '@/domain/tools';
import {readSharedDocumentFields} from './house-store';
import {closedScores} from './house-score-record';
import {readLearningCommercial} from './learning-commercial';
import {readLearningOperations} from './learning-operations';
import {readLearningEvents} from './learning-events';

// Request-scoped only. Avoid copying snapshots between people or reading different
// versions of the same event while building two sections.
function once<T>(read:()=>Promise<T>){
  let pending:Promise<T>|undefined;
  return ()=>pending??=read();
}

async function currentTraining({profile,today}:LearningContext):Promise<LearningItem[]>{
  const author=hasPermission(profile,'TRAINING_CREATE')||hasPermission(profile,'TRAINING_EDIT');
  if(!author||!hasPermission(profile,'STANDARDS_VIEW'))return [];
  const title='Training and published standards';
  try{
    const doc=await readSharedDocumentFields('tools',['trainingPrograms','standards']);
    const state=doc?.state as ToolsState;
    if(doc?.scope!=='tools'||!Array.isArray(state?.trainingPrograms)||!Array.isArray(state.standards))throw Error();
    const standards=state.standards.filter(s=>s.status==='PUBLISHED').map(standardForTraining);
    const modules=state.trainingPrograms.filter(p=>latestPublished(state.trainingPrograms,p))
      .flatMap(p=>p.modules.map(m=>({name:programName(p)+' · '+m.title,...standardReview(m,standards)})));
    const flagged=modules.filter(m=>m.review);
    return [{title,value:modules.length?flagged.length+' of '+modules.length+' modules to review':'No published modules',
      detail:'Current training library as of '+today+'. Includes missing links, revised standards and reported gaps.',
      tone:flagged.length?'review':'neutral',
      evidence:flagged.map(m=>[m.name,m.gap,...m.changes].filter(Boolean).join(' · ')),
      links:[{label:'Training library',href:'/tools/training'}]}];
  }catch{return [{title,value:'Unavailable',detail:'Could not check the current training library.'}]}
}

export async function readLearningReport(profile:AccessProfile,role:string,period:LearningPeriod,date:string,now:Date):Promise<LearningReport>{
  const today=localDate(now),{current,previous}=learningRanges(period,date,today);
  const ctx:LearningContext={profile,today,now,current,previous,
    programme:once(async()=>{
      const doc=await readSharedDocumentFields('tools',['calendarEvents','eventPlans']);
      const data=doc?.state as ToolsState;
      if(doc?.scope!=='tools'||!Array.isArray(data?.calendarEvents)||!Array.isArray(data.eventPlans))throw Error('Missing calendar');
      return {calendarEvents:data.calendarEvents,eventPlans:data.eventPlans};
    }),
    scores:once(async()=>{
      if(!canReadHouseScorecard(profile))throw Error('Scorecard access required');
      return closedScores(reportingDates(previous.from,current.to,62),now,{
        moments:hasPermission(profile,'GUEST_MOMENTS_VIEW'),manager:hasPermission(profile,'HOUSE_MANAGER_DAILY'),
        inspections:hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW')
      });
    })
  };
  const [events,ops,commercial,training]=await Promise.all([
    readLearningEvents(ctx),readLearningOperations(ctx,role),readLearningCommercial(ctx,period),currentTraining(ctx)
  ]);
  return {ok:true,asOf:now.toISOString(),period,current,previous,canExport:hasPermission(profile,'REPORT_EXPORT'),
    parts:{recurring:[...ops.recurring,...events.recurring],commercial:[...commercial,...events.commercial],
      operational:ops.operational,improvements:events.improvements,standards:[...events.standards,...ops.standards,...training]}};
}
