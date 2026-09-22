import {currentAtlasUser,atlasUnauthorized} from '@/server/atlas-auth';
import {syntheticAtlasReplayCases} from '@/domain/atlas-replay-fixtures';
import {atlasProviderConfigured} from '@/server/atlas-openai';
import {AtlasModelProviderError} from '@/server/atlas-model-provider';
import {runAtlasReplayEvaluation} from '@/server/atlas-replay-service';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const ISOLATED_TARGET='houseos-isolated-preview';
const ISOLATED_PROJECT='ibpervapzxpkpxhuownv';
const MANAGEMENT_ROLES=new Set(['Owner','General Manager']);
const noStore={'cache-control':'no-store'};

function projectRef(){
 const value=process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_URL||'';
 try{
  const url=new URL(value);
  return url.protocol==='https:'&&url.hostname.endsWith('.supabase.co')?url.hostname.split('.')[0]||null:null;
 }catch{return null}
}

function isolatedEnvironment(){
 return process.env.VERCEL==='1'
  && process.env.VERCEL_ENV!=='production'
  && process.env.VERCEL_TARGET_ENV===ISOLATED_TARGET
  && projectRef()===ISOLATED_PROJECT;
}

async function authorized(){
 if(!isolatedEnvironment())return null;
 const user=await currentAtlasUser();
 return user&&MANAGEMENT_ROLES.has(user.role)?user:null;
}

export async function GET(){
 try{
  const user=await authorized();if(!user)return atlasUnauthorized();
  return Response.json({ok:true,readOnly:true,environment:process.env.VERCEL_TARGET_ENV,candidateSha:process.env.VERCEL_GIT_COMMIT_SHA||null,supabaseProject:projectRef(),providerConfigured:await atlasProviderConfigured(),cases:syntheticAtlasReplayCases().map(({replay})=>({caseId:replay.caseId,category:replay.category,sourceKind:replay.sourceKind}))},{headers:noStore});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:'Replay status unavailable.'},{status:503,headers:noStore})}
}

export async function POST(request:Request){
 try{
  const user=await authorized();if(!user)return atlasUnauthorized();
  if(!(await atlasProviderConfigured()))return Response.json({ok:false,error:{code:'MODEL_NOT_CONFIGURED',message:'Atlas model provider is not configured.'}},{status:503,headers:noStore});
  const body=await request.json().catch(()=>null) as {caseId?:unknown;question?:unknown}|null;
  const caseId=typeof body?.caseId==='string'?body.caseId.trim().slice(0,20):'';
  const question=typeof body?.question==='string'?body.question.trim().slice(0,2000):'';
  const fixture=syntheticAtlasReplayCases().find(({replay})=>replay.caseId===caseId);
  if(!fixture)return Response.json({ok:false,error:{code:'INVALID_REPLAY_CASE',message:'A known synthetic replay case is required.'}},{status:400,headers:noStore});
  const value=structuredClone(fixture);
  if(question)value.replay.operatorQuestion=question;
  const record=await runAtlasReplayEvaluation(value);
  return Response.json({ok:true,record},{headers:noStore});
 }catch(error){
  const known=error instanceof AtlasModelProviderError;
  return Response.json({ok:false,error:{code:known?error.code:'REPLAY_EVALUATION_FAILED',message:error instanceof Error?error.message:'Replay evaluation failed.'}},{status:known?error.status:503,headers:noStore});
 }
}
