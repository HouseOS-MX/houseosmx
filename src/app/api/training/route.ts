import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {readSharedDocumentFields,readTrainingDocument,saveSharedDocument} from '@/server/house-store';
import {toolsActorScope,trainingReadPermissions} from '@/server/scoped-tools-access';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {hasPermission} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
import {linkedStandards,standardForTraining} from '@/domain/training-library';
import {assignTraining,buildTraining} from '@/server/training-library';
import {downloadMaterial,storeMaterial,TrainingInputError} from '@/server/training-material';

export const runtime='nodejs';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
const fail=(error:string,status=400)=>reply({error},status);
export async function GET(request:Request){
 try{
  const access=await authorizeDataAccess(trainingReadPermissions);
  if('response' in access)return access.response;
  const {profile,user}=access,params=new URL(request.url).searchParams;
  const author=hasPermission(profile,'TRAINING_CREATE')||hasPermission(profile,'TRAINING_EDIT');
  if(params.has('standards')){
   if(!author||!hasPermission(profile,'STANDARDS_VIEW'))return fail('Standards access required.',403);
   const doc=await readSharedDocumentFields('tools',['standards']);
   const standards=(doc?.state as ToolsState)?.standards;
   if(!Array.isArray(standards))return fail('Standards unavailable.',503);
   return reply({standards:standards.filter(s=>s.status==='PUBLISHED').map(standardForTraining)});
  }
  const doc=await readSharedDocumentFields('tools',['people','trainingPrograms','trainingProgress']);
  const state=doc?.state as ToolsState;
  const scope=toolsActorScope(state,profile,user);
  const program=state.trainingPrograms.find(p=>p.id===params.get('program'));
  const module=program?.modules.find(m=>m.id===params.get('module'));
  const file=module?.materials?.find(f=>f.id===params.get('file'));
  const assigned=state.trainingProgress.some(row=>row.programId===program?.id&&row.moduleId===module?.id&&scope.training({...row}));
  if(!file||(!author&&(!scope.trainingTeam&&!assigned||program?.status!=='PUBLISHED')))return fail('Training material unavailable.',403);
  return await downloadMaterial(file);
 }catch{return fail('Could not retrieve training material. Try again.',503)}
}

export const POST=withHumanAttribution(async(request:Request)=>{
 try{
  const access=await authorizeDataAccess(['TRAINING_CREATE','TRAINING_EDIT','TRAINING_ASSIGN']);
  if('response' in access)return access.response;
  const {user,profile}=access;
  if(request.headers.get('x-house-training')!=='1')return fail('Use Training Center to save.',403);
  if(Number(request.headers.get('content-length'))>4400000)return fail('Upload up to 4 MB per save.',413);
  const form=await request.formData();
  const assigning=form.get('action')==='assign';
  const id=String(form.get('id')||''),personId=String(form.get('person')||'');
  if(assigning?!hasPermission(profile,'TRAINING_ASSIGN'):!hasPermission(profile,'TRAINING_EDIT')&&(id||!hasPermission(profile,'TRAINING_CREATE')))return fail('Training access required.',403);
  const doc=await readTrainingDocument();
  if(!doc||!doc.state)return fail('Training unavailable.',503);
  const conflict=()=>fail('The saved data changed. Refresh and review before retrying.',409);
  if(String(doc.revision)!==form.get('revision'))return conflict();
  const state=doc.state as ToolsState;
  let next:ToolsState,programId=id;
  let uploads:Awaited<ReturnType<typeof buildTraining>>['attachments']=[];
  if(assigning)next=assignTraining(state,id,personId,String(form.get('due')||''));
  else{
   const input=JSON.parse(String(form.get('program')||'{}'));
   const built=await buildTraining(state,{...input,id},form,profile,user.displayName);
   next=built.next;uploads=built.attachments;programId=built.program.id;
  }
  const denial=sharedToolsDenial(state,next,profile,user,undefined,undefined,false,undefined,true);
  if(denial)return fail(denial,403);
  await Promise.all(uploads.map(storeMaterial));
  const saved=await saveSharedDocument('tools',next,doc.revision,user.displayName,(before,_input,attributed)=>{
   const old=before as ToolsState,stamped=attributed as ToolsState;
   if(assigning)return {...old,trainingProgress:[...old.trainingProgress,...stamped.trainingProgress.slice(old.trainingProgress.length)]};
   const updated=stamped.trainingPrograms.find(p=>p.id===programId);
   if(!updated)throw Error('Missing program.');
   return {...old,trainingPrograms:next.trainingPrograms.map(p=>p.id===programId?updated:p)};
  },true,true);
  if(!saved.ok)return conflict();
  const actual=await readSharedDocumentFields('tools',['trainingPrograms','trainingProgress']);
  const fresh=actual?.state as ToolsState;
  const found=fresh?.trainingPrograms.find(p=>p.id===programId);
  const expected=next.trainingPrograms.find(p=>p.id===programId)!;
  if(!found||found.status!==expected.status||found.title!==expected.title||found.modules.length!==expected.modules.length||
    !expected.modules.every(m=>found.modules.some(f=>f.id===m.id&&f.standardGap===m.standardGap&&
       JSON.stringify(linkedStandards(f).map(standardForTraining))===JSON.stringify(linkedStandards(m).map(standardForTraining))&&m.materials?.every(file=>f.materials?.some(r=>r.id===file.id))!==false)&&
       (!assigning||fresh.trainingProgress.some(r=>r.programId===programId&&r.moduleId===m.id&&r.personId===personId))))
   return fail('Save unconfirmed. Refresh and check Training before retrying.',503);
  return reply({ok:true,id:programId,revision:saved.document.revision});
 }catch(error){
  if(error instanceof TrainingInputError)return fail(error.message);
  return fail('Training save unconfirmed. Refresh and check the Library or Team Progress before retrying.',503);
 }
});
