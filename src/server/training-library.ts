import {randomUUID} from 'node:crypto';
import type {AccessProfile} from '@/config/access/permissions';
import {hasPermission} from '@/config/access/permissions';
import type {TrainingProgram,TrainingModule,TrainingProgress,ToolsState} from '@/domain/tools';
import {latestPublished,series,trainingVideo,linkedStandards,standardForTraining,uploadLimit} from '@/domain/training-library';
import {inspectMaterial,TrainingInputError} from './training-material';

const invalid=(message:string):never=>{throw new TrainingInputError(message)};
function text(value:unknown,label:string,max:number,required=false){
 const result=typeof value==='string'?value.trim():'';
 if(required&&!result)invalid('Enter '+label+'.');
 if(result.length>max)invalid(label+' exceeds '+max+' characters.');
 return result;
}
export function assignTraining(state:ToolsState,id:string,personId:string,dueDate:string){
 const program=state.trainingPrograms.find(p=>p.id===id);
 if(!program||!latestPublished(state.trainingPrograms,program)||!program.modules.length)throw new TrainingInputError('Choose a current published program.');
 if(!state.people.some(p=>p.active&&p.id===personId))invalid('Choose an active person.');
 if(dueDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(Date.parse(dueDate))||new Date(dueDate).toISOString().slice(0,10)!==dueDate))invalid('Check the due date.');
 const additions:TrainingProgress[]=program.modules.filter(m=>!state.trainingProgress.some(r=>r.programId===id&&r.personId===personId&&r.moduleId===m.id))
  .map(m=>({id:randomUUID(),personId,programId:id,moduleId:m.id,status:'NOT_STARTED',...(dueDate?{dueDate}:{})}));
 if(!additions.length)invalid('This version is already assigned. Refresh to see the saved progress.');
 return {...state,trainingProgress:[...state.trainingProgress,...additions]};
}

type ModuleInput=Partial<TrainingModule> & {standardId?:string;standardIds?:string[];standardVersions?:number[]};
export async function buildTraining(state:ToolsState,input:Partial<TrainingProgram>,form:FormData,profile:AccessProfile,actor:string){
 const source=state.trainingPrograms.find(p=>p.id===input.id);
 if(input.id&&!source)invalid('Program unavailable. Refresh before editing.');
 if(source&&!hasPermission(profile,'TRAINING_EDIT'))invalid('Editing training requires Training edit access.');
 const editing=source?.status==='DRAFT';
 if(editing&&state.trainingProgress.some(r=>r.programId===source?.id))invalid('This draft already has training records. Review its assignments first.');
 if(source&&!editing&&(!latestPublished(state.trainingPrograms,source)||state.trainingPrograms.some(p=>series(p)===series(source)&&p.status==='DRAFT')))invalid('Open the latest revision in the Library.');
 const publish=input.status==='PUBLISHED';
 if(!publish&&input.status!=='DRAFT')invalid('Choose Save draft or Publish.');
 const title=text(input.title,'a program title',160,true),audience=text(input.audience,'an audience',120,publish);
 if(!Array.isArray(input.modules)||!input.modules.length||input.modules.length>40)throw new TrainingInputError('Use 1 to 40 modules per program.');
 const attachments:Awaited<ReturnType<typeof inspectMaterial>>[]=[];
 const modules:TrainingModule[]=[];
 let total=0;
 for(const [index,entry] of input.modules.entries()){
  const m=entry as ModuleInput,prior=source?.modules.find(old=>old.id===m.id);
  if(!m||typeof m!=='object'||!Array.isArray(m.content))invalid('Check the lesson content.');
  const content=text(m.content?.join('\n'),'lesson text',20000).split('\n').map(s=>s.trim()).filter(Boolean);
  const materials=(m.materials||[]).map(ref=>prior?.materials?.find(file=>file.id===ref.id)??invalid('An attachment has changed. Reopen this program.'));
  for(const file of form.getAll('file'+index)){
   if(!(file instanceof File))throw new TrainingInputError('Invalid upload.');
   total+=file.size;if(total>uploadLimit)invalid('Upload up to 4 MB per save. Save a draft to add more files.');
   const item=await inspectMaterial(file);attachments.push(item);materials.push(item.material);
  }
  if(materials.length>12||new Set(materials.map(f=>f.id)).size!==materials.length)invalid('Use up to 12 distinct files per module.');
  const video=text(m.video,'video link',1100);
  if(video&&!trainingVideo(video))invalid('Use a secure https video link.');
  const before=prior?linkedStandards(prior):[];
  // Older clients may only submit one link. Never silently discard a second link.
  if(m.standardIds===undefined&&before.length>1)invalid('Reload Training to edit all linked Standards.');
  const ids=m.standardIds??(m.standardId?[m.standardId]:[]);
  if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)
   invalid('Choose each published Standard only once.');
  const canLink=hasPermission(profile,'STANDARDS_VIEW');
  if(!canLink&&JSON.stringify(ids)!==JSON.stringify(before.map(s=>s.id)))invalid('Standards access required to change these links.');
  const links=canLink?ids.map((id,i)=>{
   const linked=state.standards.find(s=>s.id===id&&s.status==='PUBLISHED');
   if(!linked)throw new TrainingInputError('Module '+(index+1)+' has an unavailable Standard. Remove or replace it.');
   if(m.standardVersions&&m.standardVersions[i]!==linked.version)invalid('A Standard changed. Reopen the lesson and review its version.');
   return standardForTraining(linked);
  }):before;
  const [standard,...additionalStandards]=links;
  const standardGap=text(m.standardGap,'missing Standard note',500);
  const question=text(m.question,'practice question',1000),answer=text(m.answer,'suggested response',3000);
  if(publish&&Boolean(question)!==Boolean(answer))invalid('Include both the practice question and the suggested response.');
  if(publish&&!content.length&&!materials.length&&!video&&!standard)invalid('Add material to module '+(index+1)+' before publishing.');
  modules.push({id:editing&&prior?prior.id:randomUUID(),title:text(m.title,'a title for module '+(index+1),180,true),
   outcome:text(m.outcome,'the learning objective for module '+(index+1),1200,publish),content,materials,video,standard,...(additionalStandards.length?{additionalStandards}:{}),...(standardGap?{standardGap}:{}),
   question,answer,evidence:text(m.evidence,'evidence',1200),assessment:text(m.assessment,'assessment',1200),source:text(m.source,'source',500)});
 }
 if(new Set(modules.map(m=>m.id)).size!==modules.length)invalid('Duplicate module. Reopen the program.');
 const id=editing&&source?source.id:randomUUID();
 const program:TrainingProgram={id,title,audience,owner:source?.owner||actor,modules,status:publish?'PUBLISHED':'DRAFT',
  seriesId:source?series(source):id,version:source?(source.version||1)+(editing?0:1):1,
  previousId:editing?source?.previousId:source?.id,changeNote:text(input.changeNote,'change note',800),
  ...(publish?{publishedAt:new Date().toISOString()}:{})};
 return {program,attachments,next:{...state,trainingPrograms:editing?state.trainingPrograms.map(p=>p.id===id?program:p):[program,...state.trainingPrograms]}};
}
